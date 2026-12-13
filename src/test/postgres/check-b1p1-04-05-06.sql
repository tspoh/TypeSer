-- Regression & acceptance checks for B1P1-04, B1P1-05, B1P1-06 and W2R-01..W2R-16 on dev_p1.
-- Compiles real register functions through compileRegisterQuery$ and installs them through
-- a_conf_rewrite_register_function_sql inside a single rolled-back transaction.
\set ON_ERROR_STOP on
BEGIN;
\if :{?test_schema}
SET LOCAL search_path=:"test_schema",pg_temp;
\else
SET LOCAL search_path=dev_p1,pg_temp;
\endif
SET LOCAL plpgsql.check_asserts=on;

-- Export live published metadata descriptors BEFORE any in-transaction ALTER TABLE swaps.
SELECT current_schema() AS test_schema,
       jsonb_agg(jsonb_build_object(
           'id', t.id,
           'name', t.type_name,
           'kind', t.typ,
           'periodicity', t.register_periodicity,
           'attributes', (
               SELECT jsonb_agg(jsonb_build_object(
                   'name', f.field_name,
                   'kind', f.field_typ,
                   'typeId', f.field_type_id,
                   'typeName', f.field_type_name,
                   'baseType', CASE WHEN pt.typtype = 'd' THEN format_type(pt.typbasetype, pt.typtypmod) END
               ) ORDER BY f.attnum)
                 FROM a_type_field_map f
                 LEFT JOIN a_type_map ft ON ft.id = f.field_type_id
                 LEFT JOIN pg_type pt ON pt.oid = ft.type_oid
                WHERE f.owner_id = t.id
           )
       ))::text AS descriptors
  FROM a_type_map t
 WHERE t.t_typ = 't'
   AND t.type_name IN (
       'bt_compare_stock', 'bt_compare_stock$balance',
       'uuid_lab_stock', 'uuid_lab_stock$balance',
       'register_lab_stock', 'register_lab_stock$balance',
       'register_lab_goods_turnover', 'register_lab_goods_turnover$turnover',
       'rrw_stock', 'rrw_stock$balance'
   )
\gset
\setenv TYPESER_W2_TEST_TYPES :descriptors
\setenv TYPESER_W2_SCHEMA :test_schema
\set generated_main `node src/test/postgres/check-b1p1-04-05-06.mjs --emit-sql`
:generated_main
SAVEPOINT original_register_fixture;
-- The original single-period checks also run on databases that already
-- have a calculated range. Restore it before the calendar tests below.
SELECT id AS stock_id FROM a_type_map WHERE class_oid='bt_compare_stock'::regclass AND t_typ='t' \gset
CALL a_set_register_balance_totals(:'stock_id',NULL);

-- The relational selector used to execute while building SQL. Its metadata
-- reads now appear in EXPLAIN. Account for them separately, keeping both
-- the input-table budgets and the once-per-query selector limit.
CREATE FUNCTION pg_temp.balance_selector_buffers(plan jsonb) RETURNS numeric LANGUAGE plpgsql AS $$
DECLARE blocks numeric; calls numeric;
BEGIN
    SELECT sum((n->>'Shared Hit Blocks')::numeric + (n->>'Shared Read Blocks')::numeric),
           sum((n->>'Actual Loops')::numeric)
      INTO blocks,calls
      FROM jsonb_path_query(plan, 'strict $.** ? (@."Function Name" == "a_register_balance_period")') AS nodes(n);
    ASSERT calls = 1 AND blocks <= 200, format('Balance period calls=%s buffers=%s',calls,blocks);
    RETURN blocks;
END $$;

-- ============================================================================
-- 1. B1P1-04: Once-per-query RLS InitPlan, full-access no-per-row check,
--    multi-user / full-access / guest on the same connection (incl. PREPARE),
--    and parallel worker execution parity.
-- ============================================================================
DO $b1p1_04$
DECLARE
    v_user1 uuid;
    v_user2 uuid := '01a1f077-59ee-7683-8410-999999990001'::uuid;
    v_nth "bt_compare_warehouse$_ref" := '0199bb10-0002-7000-8000-0000000209f8'::uuid;
    v_sth "bt_compare_warehouse$_ref" := '0199bb10-0002-7000-8000-0000000309f8'::uuid;
    v_plan jsonb;
    v_cnt_p bigint;
    v_cnt_s bigint;
    v_sum_p numeric;
    v_sum_s numeric;
    v_cnt bigint;
    v_initplan_loops numeric;
    v_pol_name text;
BEGIN
    SELECT id INTO STRICT v_user1 FROM a_auth_user WHERE dba AND email = '1@localhost';
    IF v_user2 = v_user1 THEN
        v_user2 := '01a1f077-59ee-7683-8410-888888880001'::uuid;
    END IF;

    -- 1a. Verify proparallel attributes.
    ASSERT (SELECT proparallel = 's' FROM pg_proc WHERE oid = 'a_current_user_ref()'::regprocedure),
        'a_current_user_ref() must be PARALLEL SAFE';
    ASSERT (SELECT proparallel = 's' FROM pg_proc WHERE oid = 'a_real_user_ref()'::regprocedure),
        'a_real_user_ref() must be PARALLEL SAFE';
    ASSERT (SELECT proparallel = 'r' FROM pg_proc WHERE oid = 'a_register_recorder_value(uuid,anyelement,boolean)'::regprocedure),
        'a_register_recorder_value must be PARALLEL RESTRICTED';
    ASSERT (SELECT proparallel = 'r' FROM pg_proc WHERE oid = 'a_register_balance_totals_eligible(oid,oid)'::regprocedure),
        'a_register_balance_totals_eligible must be PARALLEL RESTRICTED';
    ASSERT (SELECT proparallel = 'r' AND NOT prosecdef FROM pg_proc WHERE oid = 'a_register_balance_period(oid,oid,timestamp without time zone,uuid,boolean)'::regprocedure),
        'a_register_balance_period must be PARALLEL RESTRICTED and SECURITY INVOKER';

    -- 1b. Full-access role (table owner / DBA without r1_runtime): zero user-context Filter / InitPlan.
    EXECUTE 'EXPLAIN (ANALYZE, FORMAT JSON) SELECT count(*) FROM bt_compare_stock' INTO v_plan;
    ASSERT v_plan::text NOT LIKE '%current_setting%' AND v_plan::text NOT LIKE '%InitPlan%',
        'Full-access owner scan must not add user-context evaluation: ' || v_plan::text;

    -- Step 1.3. Under r1_runtime on bt_compare_stock: scalar InitPlan with loops=1, no JOIN, no per-row current_setting.
    PERFORM set_config('r1.current_user_ref', v_user1::text, true);
    SET LOCAL ROLE r1_runtime;
    EXECUTE 'EXPLAIN (ANALYZE, FORMAT JSON) SELECT count(*) FROM bt_compare_stock' INTO v_plan;
    ASSERT v_plan::text NOT LIKE '%current_setting%',
        'r1_runtime scan must not inline current_setting per row: ' || v_plan::text;
    ASSERT v_plan::text NOT LIKE '%"Join Type"%',
        'r1_runtime RLS check must use scalar InitPlan without extra JOIN: ' || v_plan::text;
    SELECT coalesce(sum((n->>'Actual Loops')::numeric), 0)
      INTO v_initplan_loops
      FROM jsonb_path_query(v_plan, 'strict $.** ? (@."Subplan Name" like_regex "^InitPlan")') nodes(n);
    ASSERT v_initplan_loops = 1, format('Expected scalar InitPlan loops=1, got %s: %s', v_initplan_loops, v_plan::text);

    -- 1d. Sequential queries on the SAME connection via PREPARE across User 1, Guest, and back to User 1.
    PREPARE b1p1_04_stock_cnt AS SELECT count(*) FROM bt_compare_stock;
    EXECUTE 'EXECUTE b1p1_04_stock_cnt' INTO v_cnt;
    ASSERT v_cnt = 77496, format('User 1 expected 77496 rows, got %s', v_cnt);

    PERFORM set_config('r1.current_user_ref', '', true);
    EXECUTE 'EXECUTE b1p1_04_stock_cnt' INTO v_cnt;
    ASSERT v_cnt = 0, format('Guest expected 0 rows, got %s', v_cnt);

    PERFORM set_config('r1.current_user_ref', v_user1::text, true);
    EXECUTE 'EXECUTE b1p1_04_stock_cnt' INTO v_cnt;
    ASSERT v_cnt = 77496, format('Restored User 1 expected 77496 rows, got %s', v_cnt);
    DEALLOCATE b1p1_04_stock_cnt;

    -- 1e. Parallel workers vs serial parity on the SAME data under r1_runtime (User 1 and Guest).
    SET LOCAL parallel_setup_cost = 0;
    SET LOCAL parallel_tuple_cost = 0;
    SET LOCAL min_parallel_table_scan_size = 0;
    SET LOCAL max_parallel_workers_per_gather = 2;
    EXECUTE 'EXPLAIN (ANALYZE, FORMAT JSON) SELECT count(*), sum(CASE WHEN is_debit$ THEN quantity$ ELSE -quantity$ END) FROM bt_compare_stock WHERE active$' INTO v_plan;
    ASSERT EXISTS (
        SELECT 1 FROM jsonb_path_query(v_plan, 'strict $.** ? (@."Node Type" == "Gather")') nodes(n)
         WHERE (n->>'Workers Launched')::int > 0
    ), 'Expected real parallel workers launched when parallel costs are lowered: ' || v_plan::text;
    SELECT count(*), sum(CASE WHEN is_debit$ THEN quantity$ ELSE -quantity$ END)
      INTO v_cnt_p, v_sum_p FROM bt_compare_stock WHERE active$;

    SET LOCAL max_parallel_workers_per_gather = 0;
    SELECT count(*), sum(CASE WHEN is_debit$ THEN quantity$ ELSE -quantity$ END)
      INTO v_cnt_s, v_sum_s FROM bt_compare_stock WHERE active$;
    ASSERT v_cnt_p = v_cnt_s AND v_sum_p = v_sum_s AND v_cnt_p = 77496,
        format('Parallel vs serial mismatch for User 1: (%s,%s) vs (%s,%s)', v_cnt_p, v_sum_p, v_cnt_s, v_sum_s);

    PERFORM set_config('r1.current_user_ref', '', true);
    SET LOCAL max_parallel_workers_per_gather = 2;
    SELECT count(*) INTO v_cnt_p FROM bt_compare_stock WHERE active$;
    SET LOCAL max_parallel_workers_per_gather = 0;
    SELECT count(*) INTO v_cnt_s FROM bt_compare_stock WHERE active$;
    ASSERT v_cnt_p = 0 AND v_cnt_s = 0, format('Parallel vs serial mismatch for Guest: %s vs %s', v_cnt_p, v_cnt_s);

    RESET parallel_setup_cost;
    RESET parallel_tuple_cost;
    RESET min_parallel_table_scan_size;
    RESET max_parallel_workers_per_gather;
    RESET ROLE;

    -- User-dependent restrictive policy: User 1 sees NTH only, User 2 sees STH only, Guest sees 0.
    EXECUTE format(
        'CREATE POLICY b1p1_04_two_users ON bt_compare_stock AS RESTRICTIVE FOR SELECT TO r1_runtime USING (' ||
        '((SELECT a_current_user_ref()) = %L::a_auth_user_uuid AND warehouse$ = %L::"bt_compare_warehouse$_ref") OR ' ||
        '((SELECT a_current_user_ref()) = %L::a_auth_user_uuid AND warehouse$ = %L::"bt_compare_warehouse$_ref"))',
        v_user1, v_nth, v_user2, v_sth
    );
    SET LOCAL ROLE r1_runtime;
    PREPARE b1p1_04_user_scope AS SELECT count(*) FROM bt_compare_stock;

    PERFORM set_config('r1.current_user_ref', v_user1::text, true);
    EXECUTE 'EXECUTE b1p1_04_user_scope' INTO v_cnt_p;
    PERFORM set_config('r1.current_user_ref', v_user2::text, true);
    EXECUTE 'EXECUTE b1p1_04_user_scope' INTO v_cnt_s;
    PERFORM set_config('r1.current_user_ref', '', true);
    EXECUTE 'EXECUTE b1p1_04_user_scope' INTO v_cnt;

    PERFORM set_config('r1.current_user_ref', v_user2::text, true);
    SET LOCAL parallel_setup_cost = 0;
    SET LOCAL parallel_tuple_cost = 0;
    SET LOCAL min_parallel_table_scan_size = 0;
    SET LOCAL max_parallel_workers_per_gather = 2;
    SELECT sum(CASE WHEN is_debit$ THEN quantity$ ELSE -quantity$ END) INTO v_sum_p FROM bt_compare_stock WHERE active$;
    SET LOCAL max_parallel_workers_per_gather = 0;
    SELECT sum(CASE WHEN is_debit$ THEN quantity$ ELSE -quantity$ END) INTO v_sum_s FROM bt_compare_stock WHERE active$;
    ASSERT v_sum_p = v_sum_s, format('Parallel vs serial mismatch for User 2: %s vs %s', v_sum_p, v_sum_s);

    DEALLOCATE b1p1_04_user_scope;
    RESET parallel_setup_cost;
    RESET parallel_tuple_cost;
    RESET min_parallel_table_scan_size;
    RESET max_parallel_workers_per_gather;
    RESET ROLE;

    ASSERT v_cnt_p = (SELECT count(*) FROM bt_compare_stock WHERE warehouse$ = v_nth),
        format('User 1 restricted count mismatch: %s', v_cnt_p);
    ASSERT v_cnt_s = (SELECT count(*) FROM bt_compare_stock WHERE warehouse$ = v_sth),
        format('User 2 restricted count mismatch: %s', v_cnt_s);
    ASSERT v_cnt = 0, format('Guest restricted count expected 0, got %s', v_cnt);

    DROP POLICY b1p1_04_two_users ON bt_compare_stock;

    SELECT polname INTO STRICT v_pol_name
      FROM pg_policy
     WHERE polrelid = 'bt_compare_stock'::regclass AND polcmd IN ('r', '*') AND polpermissive
     ORDER BY polname LIMIT 1;
    EXECUTE format('ALTER POLICY %I ON bt_compare_stock USING (true)', v_pol_name);
    SET LOCAL ROLE r1_runtime;
    EXECUTE 'EXPLAIN (ANALYZE, FORMAT JSON) SELECT count(*) FROM bt_compare_stock' INTO v_plan;
    ASSERT v_plan::text NOT LIKE '%current_setting%' AND v_plan::text NOT LIKE '%InitPlan%',
        'Unrestricted USING (true) policy must add zero user-context work: ' || v_plan::text;
    RESET ROLE;
    EXECUTE format('ALTER POLICY %I ON bt_compare_stock USING ((SELECT a_current_user_ref()) IS NOT NULL)', v_pol_name);

    RAISE NOTICE 'B1P1-04 checks: ALL PASS (user1_nth=%, user2_sth=%, guest=0, parallel=serial)', v_cnt_p, v_cnt_s;
END $b1p1_04$;

-- ============================================================================
-- 2. B1P1-05 & W2R-05: Fast verified policy projection cache, immediate
--    automatic invalidation on policy add/alter/drop/extra/RLS/volatility drift,
--    recovery from negative cache entry after FORCE RLS alignment without
--    republishing, non-projectable movement policy fallback, and restoration.
-- ============================================================================
DO $b1p1_05$
DECLARE
    v_user uuid;
    v_nth "bt_compare_warehouse$_ref" := '0199bb10-0002-7000-8000-0000000209f8'::uuid;
    v_sth "bt_compare_warehouse$_ref" := '0199bb10-0002-7000-8000-0000000309f8'::uuid;
    v_main oid := 'bt_compare_stock'::regclass;
    v_bal oid := '"bt_compare_stock$balance"'::regclass;
    v_plan jsonb;
    v_hits numeric;
    v_reads_totals boolean;
    v_reads_movements boolean;
BEGIN
    SELECT id INTO STRICT v_user FROM a_auth_user WHERE dba AND email = '1@localhost';
    PERFORM set_config('r1.current_user_ref', v_user::text, true);

    -- 2a. Projection table holds verified eligible=true with both tables' RLS/FORCE flags.
    ASSERT EXISTS (
        SELECT 1 FROM a_register_policy_projection
         WHERE register_oid = v_main AND totals_oid = v_bal
           AND eligible AND main_rls AND totals_rls AND NOT main_force_rls AND NOT totals_force_rls
    ), 'Missing cached eligible=true row with both RLS/FORCE flags in a_register_policy_projection';

    -- 2b. Repeated eligibility call under r1_runtime stays well below 250 buffer hits (was ~4900).
    SET LOCAL ROLE r1_runtime;
    PERFORM a_register_balance_totals_eligible(v_main, v_bal); -- warmup
    EXECUTE 'EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) SELECT a_register_balance_totals_eligible($1, $2)'
      INTO v_plan USING v_main, v_bal;
    v_hits := coalesce((v_plan #>> '{0,Plan,Shared Hit Blocks}')::numeric, 0)
            + coalesce((v_plan #>> '{0,Plan,Shared Read Blocks}')::numeric, 0);
    ASSERT v_hits < 250, format('Warm eligibility check used too many buffers: %s', v_hits);
    ASSERT a_register_balance_totals_eligible(v_main, v_bal) IS TRUE;
    RESET ROLE;

    -- 2c. ADD policy out-of-band -> next query immediately returns false & falls back to movements.
    EXECUTE format(
        'CREATE POLICY b1p1_05_dim_test ON bt_compare_stock AS RESTRICTIVE FOR SELECT TO r1_runtime USING (warehouse$ = %L::"bt_compare_warehouse$_ref")',
        v_nth
    );
    SET LOCAL ROLE r1_runtime;
    ASSERT a_register_balance_totals_eligible(v_main, v_bal) IS FALSE;
    EXECUTE 'EXPLAIN (ANALYZE, TIMING OFF, FORMAT JSON) SELECT * FROM balance(NULL::bt_compare_stock)' INTO v_plan;
    SELECT coalesce(bool_or(n->>'Relation Name' = 'bt_compare_stock$balance'), false),
           coalesce(bool_or(n->>'Relation Name' = 'bt_compare_stock'), false)
      INTO v_reads_totals, v_reads_movements
      FROM jsonb_path_query(v_plan, 'strict $.** ? (@."Actual Loops" > 0)') nodes(n);
    ASSERT NOT v_reads_totals AND v_reads_movements;
    RESET ROLE;

    -- 2d. Publish projected policy -> restores true and reads $balance with new restriction.
    CALL a_call_conf_publish_balance_policies();
    SET LOCAL ROLE r1_runtime;
    ASSERT a_register_balance_totals_eligible(v_main, v_bal) IS TRUE;
    ASSERT (SELECT count(*) FROM balance(NULL::bt_compare_stock)) =
           (SELECT count(*) FROM "bt_compare_stock$balance" WHERE warehouse$ = v_nth);
    RESET ROLE;

    -- 2e. ALTER policy out-of-band -> immediately returns false.
    EXECUTE format(
        'ALTER POLICY b1p1_05_dim_test ON bt_compare_stock USING (warehouse$ = %L::"bt_compare_warehouse$_ref")',
        v_sth
    );
    SET LOCAL ROLE r1_runtime;
    ASSERT a_register_balance_totals_eligible(v_main, v_bal) IS FALSE;
    RESET ROLE;

    -- 2f. DROP policy out-of-band (leaving stale projected policy on $balance) -> false, then restore.
    DROP POLICY b1p1_05_dim_test ON bt_compare_stock;
    SET LOCAL ROLE r1_runtime;
    ASSERT a_register_balance_totals_eligible(v_main, v_bal) IS FALSE;
    RESET ROLE;
    CALL a_call_conf_publish_balance_policies();
    SET LOCAL ROLE r1_runtime;
    ASSERT a_register_balance_totals_eligible(v_main, v_bal) IS TRUE;
    RESET ROLE;

    -- 2g. Extra rogue policy directly on $balance -> immediately returns false.
    CREATE POLICY b1p1_05_rogue_totals ON "bt_compare_stock$balance" AS PERMISSIVE FOR SELECT TO r1_runtime USING (true);
    SET LOCAL ROLE r1_runtime;
    ASSERT a_register_balance_totals_eligible(v_main, v_bal) IS FALSE;
    RESET ROLE;
    DROP POLICY b1p1_05_rogue_totals ON "bt_compare_stock$balance";

    -- 2h. Dependency volatility drift (ALTER FUNCTION ... VOLATILE) -> immediately returns false.
    CREATE OR REPLACE FUNCTION b1p1_05_dep_fn() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT true $$;
    GRANT EXECUTE ON FUNCTION b1p1_05_dep_fn() TO r1_runtime;
    CREATE POLICY b1p1_05_dep_pol ON bt_compare_stock AS RESTRICTIVE FOR SELECT TO r1_runtime USING (b1p1_05_dep_fn());
    CALL a_call_conf_publish_balance_policies();
    SET LOCAL ROLE r1_runtime;
    ASSERT a_register_balance_totals_eligible(v_main, v_bal) IS TRUE;
    RESET ROLE;
    ALTER FUNCTION b1p1_05_dep_fn() VOLATILE;
    SET LOCAL ROLE r1_runtime;
    ASSERT a_register_balance_totals_eligible(v_main, v_bal) IS FALSE;
    RESET ROLE;
    DROP POLICY b1p1_05_dep_pol ON bt_compare_stock;
    CALL a_call_conf_publish_balance_policies();
    DROP FUNCTION b1p1_05_dep_fn();

    -- 2i. W2R-05: Negative cache entry recorded during mismatched FORCE RLS must recover to TRUE
    --     on the VERY NEXT query as soon as FORCE RLS flags are aligned — WITHOUT republishing!
    ALTER TABLE bt_compare_stock FORCE ROW LEVEL SECURITY;
    CALL a_refresh_balance_policy_projection();
    ASSERT EXISTS (
        SELECT 1 FROM a_register_policy_projection
         WHERE register_oid = v_main AND totals_oid = v_bal
           AND NOT eligible AND main_force_rls AND NOT totals_force_rls
    ), 'W2R-05: expected cached negative row with main_force_rls=true, totals_force_rls=false';
    ASSERT a_register_balance_totals_eligible_full(v_main, v_bal) IS FALSE;
    SET LOCAL ROLE r1_runtime;
    ASSERT a_register_balance_totals_eligible(v_main, v_bal) IS FALSE,
        'W2R-05: mismatched FORCE RLS must return false';
    RESET ROLE;

    -- Align FORCE RLS on $balance without republishing or refreshing cache!
    ALTER TABLE "bt_compare_stock$balance" FORCE ROW LEVEL SECURITY;
    ASSERT a_register_balance_totals_eligible_full(v_main, v_bal) IS TRUE;
    SET LOCAL ROLE r1_runtime;
    ASSERT a_register_balance_totals_eligible(v_main, v_bal) IS TRUE,
        'W2R-05: aligning FORCE RLS must immediately restore totals eligibility on next query without republishing';
    RESET ROLE;

    -- Restore NO FORCE on both and refresh cache cleanly.
    ALTER TABLE bt_compare_stock NO FORCE ROW LEVEL SECURITY;
    ALTER TABLE "bt_compare_stock$balance" NO FORCE ROW LEVEL SECURITY;
    CALL a_refresh_balance_policy_projection();
    SET LOCAL ROLE r1_runtime;
    ASSERT a_register_balance_totals_eligible(v_main, v_bal) IS TRUE;
    RESET ROLE;

    -- 2j. Non-projectable movement-level policy (is_debit$) + publish -> false, no projected policies, accurate fallback.
    CREATE POLICY b1p1_05_mov_only ON bt_compare_stock AS RESTRICTIVE FOR SELECT TO r1_runtime USING (is_debit$);
    CALL a_call_conf_publish_balance_policies();
    ASSERT NOT EXISTS (SELECT 1 FROM pg_policy WHERE polrelid = v_bal AND polname LIKE 'a_balance_rls_%');
    SET LOCAL ROLE r1_runtime;
    ASSERT a_register_balance_totals_eligible(v_main, v_bal) IS FALSE;
    ASSERT (SELECT sum(quantity$) FROM balance(NULL::bt_compare_stock) WHERE warehouse$ = v_nth) =
           (SELECT sum(quantity$) FROM bt_compare_stock WHERE active$ AND is_debit$ AND warehouse$ = v_nth);
    RESET ROLE;

    -- 2k. Remove movement-level policy + publish -> restores true and projected $balance.
    DROP POLICY b1p1_05_mov_only ON bt_compare_stock;
    CALL a_call_conf_publish_balance_policies();
    SET LOCAL ROLE r1_runtime;
    ASSERT a_register_balance_totals_eligible(v_main, v_bal) IS TRUE;
    RESET ROLE;

    RAISE NOTICE 'B1P1-05 + W2R-05 checks: ALL PASS (warm_hits=%, FORCE RLS negative-cache recovery verified)', v_hits;
END $b1p1_05$;

-- ============================================================================
-- 2b. W2R-20 (dev_p1 clean state, before Section 3 mutates bt_compare_stock):
--     Short tail on either side of the former 257-row threshold over 17,548 totals rows:
--       (1) 2025-05-16 03:45 (0199bb10-0004-7000-8000-000026f509fa, Excl): 255 tail rows
--       (2) 2025-05-16 03:30 (0199bb10-0004-7000-8000-000026f409fa, Excl): 261 tail rows (> 257!)
--     Both compiled Balance and relational plan must pick tail with 0/0 parity.
-- ============================================================================
DO $w2r_20_dev_p1$
DECLARE
    v_user uuid;
    v_bal_id text;
    v_disc_bt_bnd_all text;
    v_stock_idx_name text;
    v_stock_oid oid := 'bt_compare_stock'::regclass;
    v_stock_bal_oid oid := '"bt_compare_stock$balance"'::regclass;
    v_case record;
    v_at timestamp without time zone;
    v_rec_u uuid;
    v_exp_tail numeric;
    v_rel_sql text;
    v_rel_bind jsonb;
    v_rel_exec text;
    v_pref boolean;
    v_plan jsonb;
    v_pref_ms numeric;
    v_pref_buf numeric;
    v_cmp_ms numeric;
    v_cmp_buf numeric;
    v_rel_ms numeric;
    v_rel_buf numeric;
    v_bal_loops numeric;
    v_bal_rows numeric;
    v_rel_bal_rows numeric;
    v_mov_rows numeric;
    v_rel_mov_rows numeric;
    v_rem_filter numeric;
    v_rel_rem_filter numeric;
    v_cnt bigint;
    v_diff bigint;
BEGIN
    SELECT id INTO STRICT v_user FROM a_auth_user WHERE dba AND email = '1@localhost';
    PERFORM set_config('r1.current_user_ref', v_user::text, true);
    SELECT id INTO STRICT v_bal_id FROM a_type_map WHERE type_name = 'bt_compare_stock$balance' AND t_typ = 't';
    SELECT discriminator INTO STRICT v_disc_bt_bnd_all FROM pg_temp.w2_compiled WHERE tag = 'bt_bal_boundary_all';
    SELECT indexname INTO STRICT v_stock_idx_name
      FROM pg_indexes
     WHERE schemaname = current_schema() AND tablename = 'bt_compare_stock' AND indexname LIKE 'ri_%_period_rec';

    FOR v_case IN SELECT * FROM (VALUES
        ('dev_p1 03:45 (255 tail)', timestamp '2025-05-16 03:45:00', '0199bb10-0004-7000-8000-000026f509fa'::uuid, 255::numeric),
        ('dev_p1 03:30 (261 tail)', timestamp '2025-05-16 03:30:00', '0199bb10-0004-7000-8000-000026f409fa'::uuid, 261::numeric)
    ) AS c(label, at_ts, rec_u, exp_tail) LOOP
        v_at := v_case.at_ts;
        v_rec_u := v_case.rec_u;
        v_exp_tail := v_case.exp_tail;

        SELECT out_sql, out_bindings INTO STRICT v_rel_sql, v_rel_bind
          FROM a_register_balance_relational_plan(v_bal_id, v_at, v_rec_u, false, '{}'::jsonb, NULL::text);
        v_rel_exec := replace(v_rel_sql, '$2', quote_literal(v_rel_bind::text) || '::jsonb');

        SET LOCAL ROLE r1_runtime;
        v_pref := (a_register_balance_period(v_stock_oid, v_stock_bal_oid, v_at, v_rec_u, false)).use_tail;
        ASSERT v_pref IS TRUE, format('W2R-20 %s expected use_tail=true, got %s', v_case.label, v_pref);
        EXECUTE 'EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) SELECT a_register_balance_period($1, $2, $3, $4, false)'
          INTO v_plan USING v_stock_oid, v_stock_bal_oid, v_at, v_rec_u;
        v_pref_ms := (v_plan #>> '{0,Execution Time}')::numeric;
        v_pref_buf := coalesce((v_plan #>> '{0,Plan,Shared Hit Blocks}')::numeric, 0) + coalesce((v_plan #>> '{0,Plan,Shared Read Blocks}')::numeric, 0);

        -- Warm compiled balance once, then measure EXPLAIN (ANALYZE, BUFFERS)
        EXECUTE format('SELECT count(*) FROM balance(NULL::bt_compare_stock, ROW(%L::timestamp, %L::uuid, false)::sys_register_boundary, TRUE::%I)', v_at, v_rec_u, v_disc_bt_bnd_all) INTO v_cnt;
        EXECUTE format('EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) SELECT * FROM balance(NULL::bt_compare_stock, ROW(%L::timestamp, %L::uuid, false)::sys_register_boundary, TRUE::%I)', v_at, v_rec_u, v_disc_bt_bnd_all) INTO v_plan;
        v_cmp_ms := (v_plan #>> '{0,Execution Time}')::numeric;
        v_cmp_buf := coalesce((v_plan #>> '{0,Plan,Shared Hit Blocks}')::numeric, 0) + coalesce((v_plan #>> '{0,Plan,Shared Read Blocks}')::numeric, 0);
        SELECT coalesce(sum((n->>'Actual Loops')::numeric), 0), coalesce(sum((n->>'Actual Rows')::numeric), 0) INTO v_bal_loops, v_bal_rows
          FROM jsonb_path_query(v_plan, 'strict $.** ? (@."Relation Name" == "bt_compare_stock$balance" && @."Actual Loops" > 0)') nodes(n);
        SELECT coalesce(sum((n->>'Actual Rows')::numeric), -1) INTO v_mov_rows
          FROM jsonb_path_query(v_plan, 'strict $.** ? (@."Index Name" == $idx && @."Actual Loops" > 0)', jsonb_build_object('idx', v_stock_idx_name)) nodes(n);
        SELECT coalesce(sum((n->>'Rows Removed by Filter')::numeric), 0) INTO v_rem_filter
          FROM jsonb_path_query(v_plan, 'strict $.** ? (@."Relation Name" == "bt_compare_stock" && @."Actual Loops" > 0)') nodes(n);
        ASSERT v_bal_loops = 1 AND v_mov_rows = v_exp_tail AND v_rem_filter = 0,
            format('W2R-20 %s compiled failed (bal=%s/%s mov_rows=%s exp=%s rem=%s buf=%s)',
                   v_case.label, v_bal_rows, v_bal_loops, v_mov_rows, v_exp_tail, v_rem_filter, v_cmp_buf);

        -- Warm relational SQL once, then measure EXPLAIN (ANALYZE, BUFFERS)
        EXECUTE format('SELECT count(*) FROM (%s) r', v_rel_exec) INTO v_cnt;
        EXECUTE 'EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ' || v_rel_exec INTO v_plan;
        v_rel_ms := (v_plan #>> '{0,Execution Time}')::numeric;
        v_rel_buf := coalesce((v_plan #>> '{0,Plan,Shared Hit Blocks}')::numeric, 0) + coalesce((v_plan #>> '{0,Plan,Shared Read Blocks}')::numeric, 0);
        SELECT coalesce(sum((n->>'Actual Loops')::numeric), 0), coalesce(sum((n->>'Actual Rows')::numeric), 0) INTO v_bal_loops, v_rel_bal_rows
          FROM jsonb_path_query(v_plan, 'strict $.** ? (@."Relation Name" == "bt_compare_stock$balance" && @."Actual Loops" > 0)') nodes(n);
        SELECT coalesce(sum((n->>'Actual Rows')::numeric), -1) INTO v_rel_mov_rows
          FROM jsonb_path_query(v_plan, 'strict $.** ? (@."Index Name" == $idx && @."Actual Loops" > 0)', jsonb_build_object('idx', v_stock_idx_name)) nodes(n);
        SELECT coalesce(sum((n->>'Rows Removed by Filter')::numeric), 0) INTO v_rel_rem_filter
          FROM jsonb_path_query(v_plan, 'strict $.** ? (@."Relation Name" == "bt_compare_stock" && @."Actual Loops" > 0)') nodes(n);
        ASSERT v_bal_loops = 1 AND v_rel_mov_rows = v_exp_tail AND v_rel_rem_filter = 0 AND v_rel_buf - pg_temp.balance_selector_buffers(v_plan) <= 500,
            format('W2R-20 %s relational failed (bal=%s/%s mov_rows=%s exp=%s rem=%s buf=%s)',
                   v_case.label, v_rel_bal_rows, v_bal_loops, v_rel_mov_rows, v_exp_tail, v_rel_rem_filter, v_rel_buf);

        EXECUTE format(
            $q$
            WITH rel AS (SELECT (record_value).period$, (record_value).warehouse$, (record_value).sku$, (record_value).quantity$ FROM (%s) r),
                 cmp AS (SELECT period$, warehouse$, sku$, quantity$ FROM balance(NULL::bt_compare_stock, ROW(%L::timestamp, %L::uuid, false)::sys_register_boundary, TRUE::%I)),
                 raw AS (
                     SELECT %L::sys_timestamp AS period$, warehouse$, sku$,
                            sum(CASE WHEN is_debit$ THEN quantity$::numeric ELSE -(quantity$::numeric) END)::app_number_quantity AS quantity$
                       FROM bt_compare_stock
                      WHERE active$ AND (period$, recorder$) < (%L::timestamp, %L::"bt_compare_doc$_ref")
                      GROUP BY warehouse$, sku$
                     HAVING sum(CASE WHEN is_debit$ THEN quantity$::numeric ELSE -(quantity$::numeric) END) <> 0
                 )
            SELECT (SELECT count(*) FROM (TABLE rel EXCEPT ALL TABLE raw) a)
                 + (SELECT count(*) FROM (TABLE raw EXCEPT ALL TABLE rel) b)
                 + (SELECT count(*) FROM (TABLE cmp EXCEPT ALL TABLE raw) c)
                 + (SELECT count(*) FROM (TABLE raw EXCEPT ALL TABLE cmp) d)
            $q$,
            v_rel_exec, v_at, v_rec_u, v_disc_bt_bnd_all, v_at, v_at, v_rec_u
        ) INTO v_diff;
        ASSERT v_diff = 0, format('W2R-20 %s EXCEPT ALL mismatch: %s', v_case.label, v_diff);
        RAISE NOTICE 'W2R-20 %: use_tail(% ms, % buf), compiled(out=%, bal=%, mov=%, % ms, % buf), relational(bal=%, mov=%, % ms, % buf), EXCEPT ALL=0/0',
            v_case.label, v_pref_ms, v_pref_buf, v_cnt, v_bal_rows, v_mov_rows, v_cmp_ms, v_cmp_buf,
            v_rel_bal_rows, v_rel_mov_rows, v_rel_ms, v_rel_buf;
        RESET ROLE;
    END LOOP;
END $w2r_20_dev_p1$;

-- ============================================================================
-- 3. B1P1-06 + W2R-01 + W2R-02 + W2R-03 + W2R-06:
--    All compiled functions generated via real compileRegisterQuery$ and
--    installed via a_conf_rewrite_register_function_sql (zero hand-written copies).
-- ============================================================================
DO $b1p1_06$
DECLARE
    v_user uuid;
    v_nth "bt_compare_warehouse$_ref" := '0199bb10-0002-7000-8000-0000000209f8'::uuid;
    v_sth "bt_compare_warehouse$_ref" := '0199bb10-0002-7000-8000-0000000309f8'::uuid;
    v_east "bt_compare_warehouse$_ref" := '0199bb10-0002-7000-8000-0000000509f8'::uuid;
    v_stock_id text;
    v_bal_id text;
    v_wh_fid text;
    v_v6_sql text;
    v_q2_bind jsonb;
    v_rows bigint;
    v_sum_bal numeric;
    v_sum_turn numeric;
    v_diff bigint;
    v_plan jsonb;
    v_rel_sql text;
    v_rel_bind jsonb;
    v_rel_exec text;
    v_fn_def text;
    v_v6_bal_fn regprocedure;
    v_v6_disc text;
    v_disc_boundary_wh text;
    v_disc_pos_wh text;
    v_disc_pos_all text;
    v_disc_boundary_all text;
    v_disc_uuid_ts text;
    v_sku "bt_compare_sku$_ref";
    v_sku_zero "bt_compare_sku$_ref";
    v_doc_a "bt_compare_doc$_ref";
    v_doc_b "bt_compare_doc$_ref";
    v_doc_c "bt_compare_doc$_ref";
    v_ts timestamp := '2025-05-20 10:00:00';
    v_at timestamp;
    v_inc boolean;
    v_rec uuid;
    v_expected numeric;
    v_actual_rel numeric;
    v_actual_cmp numeric;
    v_bal_loops numeric;
    v_mov_rows numeric;
    v_idx_rows numeric;
    v_rem_filter numeric;
    v_has_tuple_idx boolean;
    v_has_seq boolean;
    v_real_doc uuid;
    v_doc_3995 uuid;
    v_uuid_stock_id text;
    v_uuid_bal_id text;
    v_uuid_doc_a "uuid_lab_document$_ref";
    v_uuid_doc_b "uuid_lab_document$_ref";
    v_ext_rec uuid := '11111111-1111-4111-8111-111111111111'::uuid;
    v_ext_exp uuid := '22222222-2222-4222-8222-222222222222'::uuid;
    v_ext_can uuid := '33333333-3333-4333-8333-333333333333'::uuid;
    v_ext_ovf uuid := '44444444-4444-4444-8444-444444444444'::uuid;
    v_overflow_caught boolean;
BEGIN
    SELECT id INTO STRICT v_user FROM a_auth_user WHERE dba AND email = '1@localhost';
    PERFORM set_config('r1.current_user_ref', v_user::text, true);
    SELECT id INTO STRICT v_stock_id FROM a_type_map WHERE type_name = 'bt_compare_stock' AND t_typ = 't';
    v_bal_id := '5' || right(v_stock_id, 4);
    SELECT field_id INTO STRICT v_wh_fid FROM a_type_field_map WHERE owner_id = v_bal_id AND field_name = 'warehouse$';
    SELECT source_sql INTO STRICT v_v6_sql FROM a_dynamic_view_map WHERE view_ref = '00000000-0000-0000-0000-000409fdffec';
    SELECT m.function_oid::regprocedure INTO STRICT v_v6_bal_fn
      FROM a_generated_register_function_map m
     WHERE m.view_ref = '00000000-0000-0000-0000-000409fdffec' AND m.function_name = 'balance';
    SELECT format_type(p.proargtypes[3], NULL) INTO STRICT v_v6_disc FROM pg_proc p WHERE p.oid = v_v6_bal_fn::oid;
    SELECT discriminator INTO STRICT v_disc_boundary_wh FROM pg_temp.w2_compiled WHERE tag = 'bt_bal_boundary_wh';
    SELECT discriminator INTO STRICT v_disc_pos_wh FROM pg_temp.w2_compiled WHERE tag = 'bt_bal_pos_wh';
    SELECT discriminator INTO STRICT v_disc_pos_all FROM pg_temp.w2_compiled WHERE tag = 'bt_bal_pos_all';
    SELECT discriminator INTO STRICT v_disc_boundary_all FROM pg_temp.w2_compiled WHERE tag = 'bt_bal_boundary_all';
    SELECT discriminator INTO STRICT v_disc_uuid_ts FROM pg_temp.w2_compiled WHERE tag = 'uuid_bal_ts';

    -- 3a. Verify NO published balance/turnovers function uses jsonb_populate_record.
    FOR v_fn_def IN
        SELECT pg_get_functiondef(p.oid)
          FROM a_generated_register_function_map m
          JOIN pg_proc p ON p.oid = m.function_oid
         WHERE m.function_name IN ('balance', 'turnovers')
    LOOP
        ASSERT position('jsonb_populate_record' IN v_fn_def) = 0,
            'Generated register function must not use jsonb_populate_record: ' || left(v_fn_def, 300);
    END LOOP;

    -- 3b & 3c. V6 parity (W2R-12 full 4-column two-way EXCEPT ALL + turnover-swap mutation check)
    --          and indexed empty tail check.
    v_q2_bind := jsonb_build_object(
        'begin_period', '2025-04-01 00:00:00',
        'end_period', '2025-06-30 23:59:59',
        'warehouses', format('{%s,%s}', v_nth, v_sth)
    );
    SET LOCAL ROLE r1_runtime;
    EXECUTE format('SELECT count(*), sum(quantity$), sum(turnover$) FROM (%s) q',
        replace(v_v6_sql, '$2', quote_literal(v_q2_bind::text) || '::jsonb'))
      INTO v_rows, v_sum_bal, v_sum_turn;
    ASSERT v_rows = 7020 AND v_sum_bal = 438495 AND v_sum_turn = 191776,
        format('V6 parity mismatch: rows=%s bal=%s turn=%s', v_rows, v_sum_bal, v_sum_turn);

    -- W2R-12: Full two-way EXCEPT ALL on published V6 (warehouse$, sku$, quantity$, turnover$) vs raw movements.
    DECLARE
        v_v6_a bigint;
        v_v6_b bigint;
        v_mut_rows bigint;
        v_mut_bal numeric;
        v_mut_turn numeric;
        v_mut_a bigint;
        v_mut_b bigint;
    BEGIN
        EXECUTE format(
            $q$
            WITH v6 AS (
                     SELECT warehouse$, sku$, quantity$, turnover$ FROM (%s) q
                 ),
                 raw_bal AS (
                     SELECT warehouse$, sku$,
                            sum(CASE WHEN is_debit$ THEN quantity$::numeric ELSE -(quantity$::numeric) END)::app_number_quantity AS quantity$
                       FROM bt_compare_stock
                      WHERE active$ AND warehouse$ = ANY($1::"bt_compare_warehouse$_ref"[])
                        AND period$ < timestamp '2025-06-30 23:59:59'
                      GROUP BY warehouse$, sku$
                     HAVING sum(CASE WHEN is_debit$ THEN quantity$::numeric ELSE -(quantity$::numeric) END) <> 0
                 ),
                 raw_turn AS (
                     SELECT warehouse$, sku$,
                            sum(CASE WHEN is_debit$ THEN quantity$::numeric ELSE -(quantity$::numeric) END)::app_number_quantity AS turnover$
                       FROM bt_compare_stock
                      WHERE active$ AND warehouse$ = ANY($1::"bt_compare_warehouse$_ref"[])
                        AND period$ >= timestamp '2025-04-01 00:00:00'
                        AND period$ <= timestamp '2025-06-30 23:59:59'
                      GROUP BY warehouse$, sku$
                     HAVING sum(CASE WHEN is_debit$ THEN quantity$::numeric ELSE -(quantity$::numeric) END) <> 0
                 ),
                 raw_v6 AS (
                     SELECT b.warehouse$, b.sku$, b.quantity$, coalesce(t.turnover$, 0)::app_number_quantity AS turnover$
                       FROM raw_bal b
                       LEFT JOIN raw_turn t ON t.warehouse$ = b.warehouse$ AND t.sku$ = b.sku$
                 ),
                 pick AS (
                     SELECT warehouse$, sku$, turnover$,
                            row_number() OVER (ORDER BY warehouse$, sku$) AS rn
                       FROM (
                           SELECT DISTINCT ON (turnover$) warehouse$, sku$, turnover$
                             FROM v6
                            WHERE turnover$ IS NOT NULL AND turnover$ <> 0
                            ORDER BY turnover$, warehouse$, sku$
                       ) d
                      LIMIT 2
                 ),
                 mut AS (
                     SELECT v.warehouse$, v.sku$, v.quantity$,
                            CASE
                                WHEN v.warehouse$ = p1.warehouse$ AND v.sku$ = p1.sku$ THEN p2.turnover$
                                WHEN v.warehouse$ = p2.warehouse$ AND v.sku$ = p2.sku$ THEN p1.turnover$
                                ELSE v.turnover$
                            END AS turnover$
                       FROM v6 v
                       CROSS JOIN (SELECT warehouse$, sku$, turnover$ FROM pick WHERE rn = 1) p1
                       CROSS JOIN (SELECT warehouse$, sku$, turnover$ FROM pick WHERE rn = 2) p2
                 )
            SELECT (SELECT count(*) FROM (TABLE v6 EXCEPT ALL TABLE raw_v6) d1),
                   (SELECT count(*) FROM (TABLE raw_v6 EXCEPT ALL TABLE v6) d2),
                   (SELECT count(*) FROM mut),
                   (SELECT sum(quantity$) FROM mut),
                   (SELECT sum(turnover$) FROM mut),
                   (SELECT count(*) FROM (TABLE mut EXCEPT ALL TABLE raw_v6) m1),
                   (SELECT count(*) FROM (TABLE raw_v6 EXCEPT ALL TABLE mut) m2)
            $q$,
            replace(v_v6_sql, '$2', quote_literal(v_q2_bind::text) || '::jsonb')
        ) INTO v_v6_a, v_v6_b, v_mut_rows, v_mut_bal, v_mut_turn, v_mut_a, v_mut_b
          USING ARRAY[v_nth, v_sth];
        ASSERT v_v6_a = 0 AND v_v6_b = 0,
            format('W2R-12 full V6 EXCEPT ALL mismatch: %s / %s', v_v6_a, v_v6_b);
        ASSERT v_mut_rows = 7020 AND v_mut_bal = 438495 AND v_mut_turn = 191776,
            format('W2R-12 mutation must keep aggregates unchanged: rows=%s bal=%s turn=%s', v_mut_rows, v_mut_bal, v_mut_turn);
        ASSERT v_mut_a = 2 AND v_mut_b = 2,
            format('W2R-12 turnover-swap mutation must yield 2 / 2 in EXCEPT ALL, got %s / %s', v_mut_a, v_mut_b);
        RAISE NOTICE 'W2R-12 V6 full parity: rows=%, bal=%, turn=%, EXCEPT ALL=%/%, swap_mutation=%/%',
            v_rows, v_sum_bal, v_sum_turn, v_v6_a, v_v6_b, v_mut_a, v_mut_b;
    END;

    EXECUTE 'EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ' ||
        replace(v_v6_sql, '$2', quote_literal(v_q2_bind::text) || '::jsonb') INTO v_plan;
    ASSERT EXISTS (
        SELECT 1 FROM jsonb_path_query(v_plan, 'strict $.** ? (@."Relation Name" == "bt_compare_stock$balance")') nodes(n)
         WHERE (n->>'Actual Loops')::numeric > 0
    ), 'V6 Balance branch must read bt_compare_stock$balance';
    ASSERT EXISTS (
        SELECT 1 FROM jsonb_path_query(v_plan, 'strict $.** ? (@."Index Name" == "ri_09fb_period_rec")') nodes(n)
         WHERE (n->>'Actual Loops')::numeric = 1 AND (n->>'Actual Rows')::numeric = 0
    ), 'V6 Balance tail must check empty post-boundary movements via ri_09fb_period_rec index';

    -- 3d. Balance() without date must NEVER execute any scan on movement table bt_compare_stock.
    EXECUTE 'EXPLAIN (ANALYZE, TIMING OFF, FORMAT JSON) SELECT * FROM balance(NULL::bt_compare_stock)' INTO v_plan;
    ASSERT NOT EXISTS (
        SELECT 1 FROM jsonb_path_query(v_plan, 'strict $.** ? (@."Relation Name" == "bt_compare_stock")') nodes(n)
         WHERE (n->>'Actual Loops')::numeric > 0
    ), 'Balance() without date must not access movement table bt_compare_stock';
    ASSERT EXISTS (
        SELECT 1 FROM jsonb_path_query(v_plan, 'strict $.** ? (@."Relation Name" == "bt_compare_stock$balance")') nodes(n)
         WHERE (n->>'Actual Loops')::numeric > 0
    ), 'Balance() without date must read bt_compare_stock$balance';
    RESET ROLE;

    -- Monthly totals are initially absent. The reference always uses current
    -- totals in this mode. Exercise indexed prefix scans with present totals
    -- explicitly disabled, then restore the default for the remaining cases.
    -- 3e. W2R-02: Direction choice across before-first, early-nonempty, middle, late-middle, after-last, NULL!
    FOREACH v_at IN ARRAY ARRAY[
        '2025-01-01 00:00:00'::timestamp, -- before first movement (2025-01-06): forward, 0 rows, 0 $balance loops
        '2025-02-02 00:00:00'::timestamp, -- start of non-empty history: forward, short prefix, 0 $balance loops
        '2025-03-31 23:59:59'::timestamp, -- middle (Q1): current minus tail
        '2025-04-20 00:00:00'::timestamp, -- late-middle: totals - tail
        '2025-06-30 23:59:59'::timestamp, -- after last movement: totals - empty tail
        NULL::timestamp                   -- unbounded: direct totals, 0 movement loops
    ] LOOP
        IF v_at = timestamp '2025-01-01' THEN
            CALL a_set_register_balance_totals(v_stock_id,NULL,NULL,false);
        ELSIF v_at = timestamp '2025-03-31 23:59:59' THEN
            CALL a_set_register_balance_totals(v_stock_id,NULL);
        END IF;
        SELECT out_sql, out_bindings INTO STRICT v_rel_sql, v_rel_bind
          FROM a_register_balance_relational_plan(
              v_bal_id, v_at, NULL::uuid, CASE WHEN v_at IS NULL THEN NULL ELSE false END,
              jsonb_build_object(v_wh_fid, jsonb_build_object('members', jsonb_build_array(v_nth::text, v_sth::text), 'negated', false)),
              NULL::text
          );
        v_rel_exec := replace(v_rel_sql, '$2', quote_literal(v_rel_bind::text) || '::jsonb');
        SET LOCAL ROLE r1_runtime;
        EXECUTE format(
            $q$
            WITH rel AS (SELECT (record_value).period$, (record_value).warehouse$, (record_value).sku$, (record_value).quantity$ FROM (%s) r),
                 cmp AS (SELECT period$, warehouse$, sku$, quantity$ FROM balance(NULL::bt_compare_stock, $1::sys_timestamp, $2::"bt_compare_warehouse$_ref"[], TRUE::%s)),
                 raw AS (
                     SELECT coalesce($1, timestamp '3999-11-01')::sys_timestamp AS period$, warehouse$, sku$,
                            sum(CASE WHEN is_debit$ THEN quantity$::numeric ELSE -(quantity$::numeric) END)::app_number_quantity AS quantity$
                       FROM bt_compare_stock
                      WHERE active$ AND warehouse$ = ANY($2::uuid[])
                        AND ($1 IS NULL OR period$ < $1)
                      GROUP BY warehouse$, sku$
                     HAVING sum(CASE WHEN is_debit$ THEN quantity$::numeric ELSE -(quantity$::numeric) END) <> 0
                 )
            SELECT (SELECT count(*) FROM (TABLE rel EXCEPT ALL TABLE raw) a)
                 + (SELECT count(*) FROM (TABLE raw EXCEPT ALL TABLE rel) b)
                 + (SELECT count(*) FROM (TABLE cmp EXCEPT ALL TABLE raw) c)
                 + (SELECT count(*) FROM (TABLE raw EXCEPT ALL TABLE cmp) d)
            $q$,
            v_rel_exec, v_v6_disc
        ) INTO v_diff USING v_at, ARRAY[v_nth, v_sth];
        ASSERT v_diff = 0, format('W2R-02 parity mismatch at %s: diff=%s', coalesce(v_at::text, 'NULL'), v_diff);

        IF v_at IN ('2025-01-01 00:00:00'::timestamp, '2025-02-02 00:00:00'::timestamp) THEN
            -- Verify BOTH compiled balance AND relational plan read 0 totals and only short prefix via index!
            EXECUTE format('EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) SELECT * FROM balance(NULL::bt_compare_stock, $1::sys_timestamp, $2::"bt_compare_warehouse$_ref"[], TRUE::%s)', v_v6_disc)
              INTO v_plan USING v_at, ARRAY[v_nth, v_sth];
            SELECT coalesce(sum((n->>'Actual Loops')::numeric), 0) INTO v_bal_loops
              FROM jsonb_path_query(v_plan, 'strict $.** ? (@."Relation Name" == "bt_compare_stock$balance")') nodes(n);
            SELECT coalesce(sum((n->>'Actual Rows')::numeric * (n->>'Actual Loops')::numeric), 0) INTO v_mov_rows
              FROM jsonb_path_query(v_plan, 'strict $.** ? (@."Index Name" == "ri_09fb_period_rec" && @."Actual Loops" > 0)') nodes(n);
            ASSERT v_bal_loops = 0, format('W2R-02 compiled %s must not touch $balance (loops=%s)', v_at, v_bal_loops);
            ASSERT EXISTS (
                SELECT 1 FROM jsonb_path_query(v_plan, 'strict $.** ? (@."Index Name" == "ri_09fb_period_rec" && @."Actual Loops" > 0)') nodes(n)
            ) AND ((v_at = '2025-01-01 00:00:00'::timestamp AND v_mov_rows = 0) OR (v_at = '2025-02-02 00:00:00'::timestamp AND v_mov_rows < 5000)),
                format('W2R-02 compiled %s must use ri_09fb_period_rec on short prefix (rows=%s): %s', v_at, v_mov_rows, v_plan::text);

            EXECUTE 'EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ' || v_rel_exec INTO v_plan;
            SELECT coalesce(sum((n->>'Actual Loops')::numeric), 0) INTO v_bal_loops
              FROM jsonb_path_query(v_plan, 'strict $.** ? (@."Relation Name" == "bt_compare_stock$balance")') nodes(n);
            SELECT coalesce(sum((n->>'Actual Rows')::numeric * (n->>'Actual Loops')::numeric), 0) INTO v_mov_rows
              FROM jsonb_path_query(v_plan, 'strict $.** ? (@."Index Name" == "ri_09fb_period_rec" && @."Actual Loops" > 0)') nodes(n);
            ASSERT v_bal_loops = 0, format('W2R-02 relational %s must not touch $balance (loops=%s)', v_at, v_bal_loops);
            ASSERT EXISTS (
                SELECT 1 FROM jsonb_path_query(v_plan, 'strict $.** ? (@."Index Name" == "ri_09fb_period_rec" && @."Actual Loops" > 0)') nodes(n)
            ) AND ((v_at = '2025-01-01 00:00:00'::timestamp AND v_mov_rows = 0) OR (v_at = '2025-02-02 00:00:00'::timestamp AND v_mov_rows < 5000)),
                format('W2R-02 relational %s must use ri_09fb_period_rec on short prefix (rows=%s): %s', v_at, v_mov_rows, v_plan::text);
        ELSIF v_at IS NULL THEN
            EXECUTE format('EXPLAIN (ANALYZE, TIMING OFF, FORMAT JSON) SELECT * FROM balance(NULL::bt_compare_stock, NULL::sys_timestamp, $1::"bt_compare_warehouse$_ref"[], TRUE::%s)', v_v6_disc)
              INTO v_plan USING ARRAY[v_nth, v_sth];
            ASSERT NOT EXISTS (
                SELECT 1 FROM jsonb_path_query(v_plan, 'strict $.** ? (@."Relation Name" == "bt_compare_stock")') nodes(n)
                 WHERE (n->>'Actual Loops')::numeric > 0
            ), 'Parameterized Balance(NULL) must not scan movement table';
        END IF;
        RESET ROLE;
    END LOOP;

    -- 3f. W2R-03: Real PointInTime 2025-05-17 13:45:00 AND 4,000 same-second recorders under RLS!
    SELECT recorder$::uuid INTO STRICT v_real_doc
      FROM bt_compare_stock WHERE period$ = timestamp '2025-05-17 13:45:00' LIMIT 1;

    -- 3f-1. Real data PointInTime (5 tail rows Excluding, 3 tail rows Including): must use ri_09fb_period_rec tuple Index Cond!
    SET LOCAL ROLE r1_runtime;
    EXECUTE format('EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) SELECT * FROM balance(NULL::bt_compare_stock, ROW(%L::timestamp, %L::uuid)::sys_register_document_position, TRUE::%I)',
        '2025-05-17 13:45:00', v_real_doc, v_disc_pos_all) INTO v_plan;
    SELECT coalesce(bool_or((n->>'Index Cond') LIKE '%ROW(%'), false),
           coalesce(sum((n->>'Actual Rows')::numeric), -1)
      INTO v_has_tuple_idx, v_idx_rows
      FROM jsonb_path_query(v_plan, 'strict $.** ? (@."Index Name" == "ri_09fb_period_rec" && @."Actual Loops" > 0)') nodes(n);
    SELECT coalesce(bool_or((n->>'Node Type') = 'Seq Scan' AND (n->>'Relation Name') = 'bt_compare_stock' AND (n->>'Actual Loops')::numeric > 0), false)
      INTO v_has_seq FROM jsonb_path_query(v_plan, 'strict $.**') nodes(n);
    ASSERT v_has_tuple_idx AND NOT v_has_seq AND v_idx_rows = 5,
        format('W2R-03 compiled PointInTime failed indexed tail (tuple=%s seq=%s rows=%s): %s', v_has_tuple_idx, v_has_seq, v_idx_rows, v_plan::text);

    EXECUTE format('EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) SELECT * FROM balance(NULL::bt_compare_stock, ROW(%L::timestamp, %L::uuid, true)::sys_register_boundary, TRUE::%I)',
        '2025-05-17 13:45:00', v_real_doc, v_disc_boundary_all) INTO v_plan;
    SELECT coalesce(bool_or((n->>'Index Cond') LIKE '%ROW(%' AND (n->>'Index Cond') LIKE '%> ROW(%'), false),
           coalesce(sum((n->>'Actual Rows')::numeric), -1)
      INTO v_has_tuple_idx, v_idx_rows
      FROM jsonb_path_query(v_plan, 'strict $.** ? (@."Index Name" == "ri_09fb_period_rec" && @."Actual Loops" > 0)') nodes(n);
    SELECT coalesce(sum((n->>'Rows Removed by Filter')::numeric), 0) INTO v_rem_filter
      FROM jsonb_path_query(v_plan, 'strict $.** ? (@."Relation Name" == "bt_compare_stock" && @."Actual Loops" > 0)') nodes(n);
    ASSERT v_has_tuple_idx AND v_idx_rows = 3 AND v_rem_filter = 0,
        format('W2R-10 compiled Boundary(PointInTime, Incl) must use strict > in Index Cond (tuple=%s rows=%s rem=%s): %s', v_has_tuple_idx, v_idx_rows, v_rem_filter, v_plan::text);
    RESET ROLE;

    FOR v_inc IN SELECT unnest(ARRAY[false, true]) LOOP
        SELECT out_sql, out_bindings INTO STRICT v_rel_sql, v_rel_bind
          FROM a_register_balance_relational_plan(v_bal_id, timestamp '2025-05-17 13:45:00', v_real_doc, v_inc, '{}'::jsonb, NULL::text);
        v_rel_exec := replace(v_rel_sql, '$2', quote_literal(v_rel_bind::text) || '::jsonb');
        SET LOCAL ROLE r1_runtime;
        EXECUTE 'EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ' || v_rel_exec INTO v_plan;
        SELECT coalesce(bool_or((n->>'Index Cond') LIKE '%ROW(%'), false),
               coalesce(sum((n->>'Actual Rows')::numeric), -1)
          INTO v_has_tuple_idx, v_idx_rows
          FROM jsonb_path_query(v_plan, 'strict $.** ? (@."Index Name" == "ri_09fb_period_rec" && @."Actual Loops" > 0)') nodes(n);
        SELECT coalesce(sum((n->>'Rows Removed by Filter')::numeric), 0) INTO v_rem_filter
          FROM jsonb_path_query(v_plan, 'strict $.** ? (@."Relation Name" == "bt_compare_stock" && @."Actual Loops" > 0)') nodes(n);
        ASSERT v_has_tuple_idx AND v_rem_filter = 0 AND v_idx_rows = CASE WHEN v_inc THEN 3 ELSE 5 END,
            format('W2R-03 relational PointInTime inc=%s failed indexed tail (tuple=%s rows=%s rem=%s)', v_inc, v_has_tuple_idx, v_idx_rows, v_rem_filter);
        RESET ROLE;
    END LOOP;

    -- 3f-2. 4,000 distinct recorders in ONE second (2025-05-17 13:44:00), position #3,995 near end of group!
    INSERT INTO bt_compare_stock(period$, recorder$, rn$, active$, is_debit$, warehouse$, sku$, quantity$)
    SELECT timestamp '2025-05-17 13:44:00', d.ref$, 9901, true, true, v_east,
           (SELECT ref$ FROM bt_compare_sku ORDER BY ref$ LIMIT 1), 1
      FROM (SELECT ref$ FROM bt_compare_doc ORDER BY ref$ LIMIT 4000) d;
    CALL a_call_rebuild_register_auxiliary(v_stock_id);
    ANALYZE bt_compare_stock;
    SELECT ref$::uuid INTO STRICT v_doc_3995 FROM bt_compare_doc ORDER BY ref$ LIMIT 1 OFFSET 3994;

    FOR v_inc IN SELECT unnest(ARRAY[false, true]) LOOP
        SELECT out_sql, out_bindings INTO STRICT v_rel_sql, v_rel_bind
          FROM a_register_balance_relational_plan(v_bal_id, timestamp '2025-05-17 13:44:00', v_doc_3995, v_inc, '{}'::jsonb, NULL::text);
        v_rel_exec := replace(v_rel_sql, '$2', quote_literal(v_rel_bind::text) || '::jsonb');
        SET LOCAL ROLE r1_runtime;

        -- Compiled Boundary(PointInTime, Including/Excluding): must read <= 25 index rows (NOT 4000+)!
        EXECUTE format('EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) SELECT * FROM balance(NULL::bt_compare_stock, ROW(%L::timestamp, %L::uuid, %L::boolean)::sys_register_boundary, TRUE::%I)',
            '2025-05-17 13:44:00', v_doc_3995, v_inc, v_disc_boundary_all) INTO v_plan;
        SELECT coalesce(sum((n->>'Actual Rows')::numeric), -1) INTO v_idx_rows
          FROM jsonb_path_query(v_plan, 'strict $.** ? (@."Index Name" == "ri_09fb_period_rec" && @."Actual Loops" > 0)') nodes(n);
        ASSERT v_idx_rows BETWEEN 1 AND 25,
            format('W2R-03 4000-same-second compiled Boundary inc=%s read too many index rows: %s', v_inc, v_idx_rows);

        -- Relational plan: must read <= 25 index rows and 0 filtered rows!
        EXECUTE 'EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ' || v_rel_exec INTO v_plan;
        SELECT coalesce(sum((n->>'Actual Rows')::numeric), -1) INTO v_idx_rows
          FROM jsonb_path_query(v_plan, 'strict $.** ? (@."Index Name" == "ri_09fb_period_rec" && @."Actual Loops" > 0)') nodes(n);
        SELECT coalesce(sum((n->>'Rows Removed by Filter')::numeric), 0) INTO v_rem_filter
          FROM jsonb_path_query(v_plan, 'strict $.** ? (@."Relation Name" == "bt_compare_stock" && @."Actual Loops" > 0)') nodes(n);
        ASSERT v_idx_rows BETWEEN 1 AND 25 AND v_rem_filter = 0,
            format('W2R-03 4000-same-second relational inc=%s failed (rows=%s rem=%s)', v_inc, v_idx_rows, v_rem_filter);

        -- Full EXCEPT ALL parity on the 4000-same-second fixture (compiled Boundary + relational vs raw movements)!
        EXECUTE format(
            $q$
            WITH rel AS (SELECT (record_value).warehouse$, (record_value).sku$, (record_value).quantity$ FROM (%s) r WHERE (record_value).warehouse$ = %L),
                 cmp AS (SELECT warehouse$, sku$, quantity$ FROM balance(NULL::bt_compare_stock, ROW(%L::timestamp, %L::uuid, %L::boolean)::sys_register_boundary, TRUE::%I) WHERE warehouse$ = %L),
                 raw AS (
                     SELECT warehouse$, sku$, sum(CASE WHEN is_debit$ THEN quantity$::numeric ELSE -(quantity$::numeric) END)::app_number_quantity AS quantity$
                       FROM bt_compare_stock
                      WHERE active$ AND warehouse$ = %L
                        AND (CASE WHEN %L::boolean THEN (period$, recorder$) <= (%L::timestamp, %L::"bt_compare_doc$_ref")
                                          ELSE (period$, recorder$) <  (%L::timestamp, %L::"bt_compare_doc$_ref") END)
                      GROUP BY warehouse$, sku$
                     HAVING sum(CASE WHEN is_debit$ THEN quantity$::numeric ELSE -(quantity$::numeric) END) <> 0
                 )
            SELECT (SELECT count(*) FROM (TABLE rel EXCEPT ALL TABLE raw) a)
                 + (SELECT count(*) FROM (TABLE raw EXCEPT ALL TABLE rel) b)
                 + (SELECT count(*) FROM (TABLE cmp EXCEPT ALL TABLE raw) c)
                 + (SELECT count(*) FROM (TABLE raw EXCEPT ALL TABLE cmp) d)
            $q$,
            v_rel_exec, v_east, '2025-05-17 13:44:00', v_doc_3995, v_inc, v_disc_boundary_all, v_east,
            v_east, v_inc, '2025-05-17 13:44:00', v_doc_3995, '2025-05-17 13:44:00', v_doc_3995
        ) INTO v_diff;
        ASSERT v_diff = 0, format('W2R-03 4000-same-second parity mismatch inc=%s: diff=%s', v_inc, v_diff);
        RESET ROLE;
    END LOOP;

    -- Direct PointInTime on 4000-same-second fixture (compiled bt_bal_pos_all) -> <= 25 index rows!
    SET LOCAL ROLE r1_runtime;
    EXECUTE format('EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) SELECT * FROM balance(NULL::bt_compare_stock, ROW(%L::timestamp, %L::uuid)::sys_register_document_position, TRUE::%I)',
        '2025-05-17 13:44:00', v_doc_3995, v_disc_pos_all) INTO v_plan;
    SELECT coalesce(sum((n->>'Actual Rows')::numeric), -1) INTO v_idx_rows
      FROM jsonb_path_query(v_plan, 'strict $.** ? (@."Index Name" == "ri_09fb_period_rec" && @."Actual Loops" > 0)') nodes(n);
    ASSERT v_idx_rows BETWEEN 1 AND 25,
        format('W2R-03 4000-same-second compiled PointInTime read too many index rows: %s', v_idx_rows);
    RESET ROLE;

    -- 3g. W2R-06: All 6 boundary combinations, direct PointInTime, typed NULL, zero-current key,
    --     and non-projectable RLS using REAL compiled bt_bal_boundary_wh & bt_bal_pos_wh!
    SELECT ref$ INTO STRICT v_doc_a FROM bt_compare_doc ORDER BY ref$ LIMIT 1 OFFSET 0;
    SELECT ref$ INTO STRICT v_doc_b FROM bt_compare_doc ORDER BY ref$ LIMIT 1 OFFSET 1;
    SELECT ref$ INTO STRICT v_doc_c FROM bt_compare_doc ORDER BY ref$ LIMIT 1 OFFSET 2;
    ASSERT v_doc_a < v_doc_b AND v_doc_b < v_doc_c;

    SELECT ref$ INTO STRICT v_sku FROM bt_compare_sku s
     WHERE NOT EXISTS (SELECT 1 FROM bt_compare_stock st WHERE st.warehouse$ = v_east AND st.sku$ = s.ref$)
     ORDER BY ref$ LIMIT 1 OFFSET 0;
    SELECT ref$ INTO STRICT v_sku_zero FROM bt_compare_sku s
     WHERE NOT EXISTS (SELECT 1 FROM bt_compare_stock st WHERE st.warehouse$ = v_east AND st.sku$ = s.ref$)
     ORDER BY ref$ LIMIT 1 OFFSET 1;

    INSERT INTO bt_compare_stock(period$, recorder$, rn$, active$, is_debit$, warehouse$, sku$, quantity$) VALUES
        ('2025-05-19 10:00:00', v_doc_c, 9101, true, true,  v_east, v_sku, 10),
        (v_ts,                  v_doc_a, 9102, true, true,  v_east, v_sku, 20),
        (v_ts,                  v_doc_b, 9103, true, true,  v_east, v_sku, 30),
        ('2025-05-21 10:00:00', v_doc_c, 9104, true, true,  v_east, v_sku, 40),
        ('2025-05-18 10:00:00', v_doc_a, 9105, true, true,  v_east, v_sku_zero, 45),
        ('2025-05-22 10:00:00', v_doc_b, 9106, true, false, v_east, v_sku_zero, 45);
    CALL a_call_rebuild_register_auxiliary(v_stock_id);

    ASSERT NOT EXISTS (SELECT 1 FROM "bt_compare_stock$balance" WHERE warehouse$ = v_east AND sku$ = v_sku_zero);
    ASSERT (SELECT quantity$ FROM "bt_compare_stock$balance" WHERE warehouse$ = v_east AND sku$ = v_sku) = 100;

    FOR v_rec, v_inc, v_expected IN
        SELECT * FROM (VALUES
            (NULL::uuid,    false, 10::numeric),
            (NULL::uuid,    true,  60::numeric),
            (v_doc_a::uuid, false, 10::numeric),
            (v_doc_a::uuid, true,  30::numeric),
            (v_doc_b::uuid, false, 30::numeric),
            (v_doc_b::uuid, true,  60::numeric)
        ) AS cases(rec, inc, exp)
    LOOP
        SELECT out_sql, out_bindings INTO STRICT v_rel_sql, v_rel_bind
          FROM a_register_balance_relational_plan(v_bal_id, v_ts, v_rec, v_inc, jsonb_build_object(v_wh_fid, v_east::text), NULL::text);
        v_rel_exec := replace(v_rel_sql, '$2', quote_literal(v_rel_bind::text) || '::jsonb');
        SET LOCAL ROLE r1_runtime;
        EXECUTE format('SELECT coalesce((SELECT (record_value).quantity$ FROM (%s) q WHERE (record_value).sku$ = %L), 0)', v_rel_exec, v_sku) INTO v_actual_rel;
        EXECUTE format('SELECT coalesce((SELECT quantity$ FROM balance(NULL::bt_compare_stock, ROW($1, $2, $3)::sys_register_boundary, $4, TRUE::%I) WHERE sku$ = $5), 0)', v_disc_boundary_wh)
          INTO v_actual_cmp USING v_ts, v_rec, v_inc, v_east, v_sku;
        ASSERT v_actual_rel = v_expected AND v_actual_cmp = v_expected,
            format('Real compiled boundary mismatch rec=%s inc=%s: exp=%s rel=%s cmp=%s', v_rec, v_inc, v_expected, v_actual_rel, v_actual_cmp);

        EXECUTE format('SELECT coalesce((SELECT (record_value).quantity$ FROM (%s) q WHERE (record_value).sku$ = %L), 0)', v_rel_exec, v_sku_zero) INTO v_actual_rel;
        EXECUTE format('SELECT coalesce((SELECT quantity$ FROM balance(NULL::bt_compare_stock, ROW($1, $2, $3)::sys_register_boundary, $4, TRUE::%I) WHERE sku$ = $5), 0)', v_disc_boundary_wh)
          INTO v_actual_cmp USING v_ts, v_rec, v_inc, v_east, v_sku_zero;
        ASSERT v_actual_rel = 45 AND v_actual_cmp = 45,
            format('Zero-current key mismatch at v_ts: rel=%s cmp=%s', v_actual_rel, v_actual_cmp);
        RESET ROLE;
    END LOOP;

    -- Direct PointInTime (real compiled bt_bal_pos_wh) + typed NULL!
    SET LOCAL ROLE r1_runtime;
    EXECUTE format('SELECT coalesce((SELECT quantity$ FROM balance(NULL::bt_compare_stock, ROW($1, $2)::sys_register_document_position, $3, TRUE::%I) WHERE sku$ = $4), 0)', v_disc_pos_wh)
      INTO v_actual_cmp USING v_ts, v_doc_b::uuid, v_east, v_sku;
    ASSERT v_actual_cmp = 30, format('Direct PointInTime expected 30, got %s', v_actual_cmp);
    EXECUTE format('SELECT coalesce((SELECT quantity$ FROM balance(NULL::bt_compare_stock, NULL::sys_register_document_position, $1, TRUE::%I) WHERE sku$ = $2), 0)', v_disc_pos_wh)
      INTO v_actual_cmp USING v_east, v_sku;
    ASSERT v_actual_cmp = 100, format('NULL::sys_register_document_position expected 100, got %s', v_actual_cmp);
    EXECUTE format('SELECT coalesce((SELECT quantity$ FROM balance(NULL::bt_compare_stock, NULL::sys_register_boundary, $1, TRUE::%I) WHERE sku$ = $2), 0)', v_disc_boundary_wh)
      INTO v_actual_cmp USING v_east, v_sku_zero;
    ASSERT v_actual_cmp = 0, format('Zero-current key at NULL boundary expected 0, got %s', v_actual_cmp);
    RESET ROLE;

    -- Non-projectable movement-level policy (hide doc_b) tested against REAL compiled bt_bal_boundary_wh + relational!
    EXECUTE format('CREATE POLICY b1p1_06_hide_doc_b ON bt_compare_stock AS RESTRICTIVE FOR SELECT TO r1_runtime USING (recorder$ <> %L::"bt_compare_doc$_ref")', v_doc_b);
    CALL a_call_conf_publish_balance_policies();
    SELECT out_sql, out_bindings INTO STRICT v_rel_sql, v_rel_bind
      FROM a_register_balance_relational_plan(v_bal_id, v_ts, v_doc_b::uuid, true, jsonb_build_object(v_wh_fid, v_east::text), NULL::text);
    v_rel_exec := replace(v_rel_sql, '$2', quote_literal(v_rel_bind::text) || '::jsonb');
    SET LOCAL ROLE r1_runtime;
    EXECUTE format('SELECT coalesce((SELECT (record_value).quantity$ FROM (%s) q WHERE (record_value).sku$ = %L), 0)', v_rel_exec, v_sku) INTO v_actual_rel;
    EXECUTE format('SELECT coalesce((SELECT quantity$ FROM balance(NULL::bt_compare_stock, ROW($1, $2, true)::sys_register_boundary, $3, TRUE::%I) WHERE sku$ = $4), 0)', v_disc_boundary_wh)
      INTO v_actual_cmp USING v_ts, v_doc_b::uuid, v_east, v_sku;
    ASSERT v_actual_rel = 30 AND v_actual_cmp = 30,
        format('Non-projectable RLS fallback mismatch: expected=30 rel=%s cmp=%s', v_actual_rel, v_actual_cmp);
    RESET ROLE;
    DROP POLICY b1p1_06_hide_doc_b ON bt_compare_stock;
    CALL a_call_conf_publish_balance_policies();

    -- 3h. W2R-01: sys_integer (-2147483648 INT_MIN) receipt, expense, cancellation, and genuine overflow!
    SELECT id INTO STRICT v_uuid_stock_id FROM a_type_map WHERE type_name = 'uuid_lab_stock' AND t_typ = 't';
    v_uuid_bal_id := '5' || right(v_uuid_stock_id, 4);
    CREATE POLICY w2r01_uuid_read ON uuid_lab_stock AS PERMISSIVE FOR SELECT TO r1_runtime
        USING ((SELECT a_current_user_ref()) IS NOT NULL);
    CALL a_call_conf_publish_balance_policies();

    SELECT ('00000000-0000-4000-8000-00000001' || right(id, 4))::"uuid_lab_document$_ref",
           ('00000000-0000-4000-8000-00000002' || right(id, 4))::"uuid_lab_document$_ref"
      INTO STRICT v_uuid_doc_a, v_uuid_doc_b
      FROM a_type_map WHERE type_name = 'uuid_lab_document' AND t_typ = 't';

    DELETE FROM uuid_lab_stock;
    -- Earlier history on a separate key so totals-minus-tail (3 tail + 3 totals = 6) beats forward (13 rows) on May 2!
    INSERT INTO uuid_lab_stock(period$, recorder$, rn$, active$, is_debit$, source_id$, external_id$, quantity$)
    SELECT timestamp '2025-04-01 00:00:00' + make_interval(days => g), v_uuid_doc_a, 100 + g, true, true,
           '55555555-5555-4555-8555-555555555555'::uuid, '55555555-5555-4555-8555-555555555555'::uuid, 1
      FROM generate_series(1, 10) AS g;
    INSERT INTO uuid_lab_stock(period$, recorder$, rn$, active$, is_debit$, source_id$, external_id$, quantity$) VALUES
        -- Exact reviewer case: receipt +1 (May 1), receipt INT_MIN (May 3) -> total -2147483647, May 2 = +1
        ('2025-05-01 00:00:00', v_uuid_doc_a, 1, true, true,  v_ext_rec, v_ext_rec, 1),
        ('2025-05-03 00:00:00', v_uuid_doc_b, 1, true, true,  v_ext_rec, v_ext_rec, -2147483648),
        -- INT_MIN expense: receipt -10 (May 1), expense INT_MIN (May 3, adds +2147483648) -> total +2147483638, May 2 = -10
        ('2025-05-01 00:00:00', v_uuid_doc_a, 2, true, true,  v_ext_exp, v_ext_exp, -10),
        ('2025-05-03 00:00:00', v_uuid_doc_b, 2, true, false, v_ext_exp, v_ext_exp, -2147483648),
        -- Mutual cancellation: receipt INT_MIN (May 1), expense INT_MIN (May 3) -> total 0 (absent from $balance), May 2 = -2147483648
        ('2025-05-01 00:00:00', v_uuid_doc_a, 3, true, true,  v_ext_can, v_ext_can, -2147483648),
        ('2025-05-03 00:00:00', v_uuid_doc_b, 3, true, false, v_ext_can, v_ext_can, -2147483648);
    CALL a_call_rebuild_register_auxiliary(v_uuid_stock_id);
    ANALYZE uuid_lab_stock;
    ANALYZE "uuid_lab_stock$balance";

    ASSERT (SELECT quantity$ FROM "uuid_lab_stock$balance" WHERE external_id$ = v_ext_rec) = -2147483647;
    ASSERT (SELECT quantity$ FROM "uuid_lab_stock$balance" WHERE external_id$ = v_ext_exp) = 2147483638;
    ASSERT NOT EXISTS (SELECT 1 FROM "uuid_lab_stock$balance" WHERE external_id$ = v_ext_can);

    -- Check BOTH tail-eligible mode (May 2 12:00 -> use_tail=true) AND fallback movement mode (non-projectable policy)!
    FOR v_inc IN SELECT unnest(ARRAY[true, false]) LOOP
        IF NOT v_inc THEN
            CREATE POLICY w2r01_force_fallback ON uuid_lab_stock AS RESTRICTIVE FOR SELECT TO r1_runtime USING (rn$ > 0);
            CALL a_call_conf_publish_balance_policies();
        END IF;
        SELECT out_sql, out_bindings INTO STRICT v_rel_sql, v_rel_bind
          FROM a_register_balance_relational_plan(v_uuid_bal_id, timestamp '2025-05-02 12:00:00', NULL::uuid, false, '{}'::jsonb, NULL::text);
        v_rel_exec := replace(v_rel_sql, '$2', quote_literal(v_rel_bind::text) || '::jsonb');
        SET LOCAL ROLE r1_runtime;
        ASSERT (SELECT a_register_balance_totals_eligible('uuid_lab_stock'::regclass, '"uuid_lab_stock$balance"'::regclass)) = v_inc;
        IF v_inc THEN
            ASSERT (a_register_balance_period('uuid_lab_stock'::regclass, '"uuid_lab_stock$balance"'::regclass, timestamp '2025-05-02 12:00:00', NULL, false)).use_tail IS TRUE,
                'W2R-01: May 2 12:00 must exercise totals-minus-tail path';
        END IF;
        EXECUTE format(
            $q$
            WITH rel AS (SELECT (record_value).external_id$, (record_value).quantity$ FROM (%s) r),
                 cmp AS (SELECT external_id$, quantity$ FROM balance(NULL::uuid_lab_stock, timestamp '2025-05-02 12:00:00'::sys_timestamp, TRUE::%I)),
                 raw AS (
                     SELECT external_id$, sum(CASE WHEN is_debit$ THEN quantity$::numeric ELSE -(quantity$::numeric) END)::sys_integer AS quantity$
                       FROM uuid_lab_stock WHERE active$ AND period$ < timestamp '2025-05-02 12:00:00'
                      GROUP BY external_id$
                     HAVING sum(CASE WHEN is_debit$ THEN quantity$::numeric ELSE -(quantity$::numeric) END) <> 0
                 )
            SELECT (SELECT count(*) FROM (TABLE rel EXCEPT ALL TABLE raw) a)
                 + (SELECT count(*) FROM (TABLE raw EXCEPT ALL TABLE rel) b)
                 + (SELECT count(*) FROM (TABLE cmp EXCEPT ALL TABLE raw) c)
                 + (SELECT count(*) FROM (TABLE raw EXCEPT ALL TABLE cmp) d)
            $q$,
            v_rel_exec, v_disc_uuid_ts
        ) INTO v_diff;
        ASSERT v_diff = 0, format('W2R-01 parity mismatch (tail_eligible=%s): diff=%s', v_inc, v_diff);

        EXECUTE format('SELECT quantity$ FROM balance(NULL::uuid_lab_stock, timestamp ''2025-05-02 12:00:00''::sys_timestamp, TRUE::%I) WHERE external_id$ = %L', v_disc_uuid_ts, v_ext_rec) INTO v_actual_cmp;
        ASSERT v_actual_cmp = 1, format('W2R-01 reviewer case must return 1, got %s', v_actual_cmp);
        EXECUTE format('SELECT quantity$ FROM balance(NULL::uuid_lab_stock, timestamp ''2025-05-02 12:00:00''::sys_timestamp, TRUE::%I) WHERE external_id$ = %L', v_disc_uuid_ts, v_ext_exp) INTO v_actual_cmp;
        ASSERT v_actual_cmp = -10, format('W2R-01 INT_MIN expense case must return -10, got %s', v_actual_cmp);
        EXECUTE format('SELECT quantity$ FROM balance(NULL::uuid_lab_stock, timestamp ''2025-05-02 12:00:00''::sys_timestamp, TRUE::%I) WHERE external_id$ = %L', v_disc_uuid_ts, v_ext_can) INTO v_actual_cmp;
        ASSERT v_actual_cmp = -2147483648, format('W2R-01 cancellation case must return -2147483648, got %s', v_actual_cmp);
        RESET ROLE;
    END LOOP;

    -- Genuine final domain overflow (-2147483648 + -1 = -2147483649) must raise SQLSTATE 22003 in BOTH paths!
    INSERT INTO uuid_lab_stock(period$, recorder$, rn$, active$, is_debit$, source_id$, external_id$, quantity$) VALUES
        ('2025-05-01 00:00:00', v_uuid_doc_a, 4, true, true, v_ext_ovf, v_ext_ovf, -2147483648),
        ('2025-05-01 12:00:00', v_uuid_doc_b, 4, true, true, v_ext_ovf, v_ext_ovf, -1);
    SELECT out_sql, out_bindings INTO STRICT v_rel_sql, v_rel_bind
      FROM a_register_balance_relational_plan(v_uuid_bal_id, timestamp '2025-05-02 12:00:00', NULL::uuid, false, '{}'::jsonb, NULL::text);
    v_rel_exec := replace(v_rel_sql, '$2', quote_literal(v_rel_bind::text) || '::jsonb');
    SET LOCAL ROLE r1_runtime;
    v_overflow_caught := false;
    BEGIN
        EXECUTE format('SELECT count(quantity$) FROM balance(NULL::uuid_lab_stock, timestamp ''2025-05-02 12:00:00''::sys_timestamp, TRUE::%I)', v_disc_uuid_ts) INTO v_rows;
    EXCEPTION WHEN numeric_value_out_of_range THEN
        v_overflow_caught := true;
    END;
    ASSERT v_overflow_caught, 'W2R-01 compiled balance must raise 22003 on genuine integer overflow';
    v_overflow_caught := false;
    BEGIN
        EXECUTE format('SELECT count(record_value) FROM (%s) q', v_rel_exec) INTO v_rows;
    EXCEPTION WHEN numeric_value_out_of_range THEN
        v_overflow_caught := true;
    END;
    ASSERT v_overflow_caught, 'W2R-01 relational plan must raise 22003 on genuine integer overflow';
    RESET ROLE;

    RAISE NOTICE 'B1P1-06 + W2R-01/02/03/06 (main) checks: ALL PASS';
END $b1p1_06$;

-- ============================================================================
-- 4. W2R-06: Physical pg_attribute.attnum != logical metadata order with
--    dropped-column holes on TWO same-type fields for BOTH balance & turnovers!
-- ============================================================================
DO $swap_ddl$
DECLARE
    v_pk text;
BEGIN
    -- Swap product$ and warehouse$ (both app_string_name) on register_lab_stock$balance!
    -- Logical order was [period$, product$, warehouse$, quantity$, amount$].
    -- Physical order becomes [period$, <dropped>, warehouse$, quantity$, amount$, product$].
    SELECT conname INTO STRICT v_pk FROM pg_constraint
     WHERE conrelid = '"register_lab_stock$balance"'::regclass AND contype = 'p';
    EXECUTE format('ALTER TABLE "register_lab_stock$balance" DROP CONSTRAINT %I', v_pk);
    ALTER TABLE "register_lab_stock$balance" DROP COLUMN product$ CASCADE;
    ALTER TABLE "register_lab_stock$balance" ADD COLUMN product$ app_string_name NOT NULL DEFAULT '';
    EXECUTE format('ALTER TABLE "register_lab_stock$balance" ADD CONSTRAINT %I PRIMARY KEY (period$, product$, warehouse$)', v_pk);

    -- Swap receipt_quantity$ and issue_quantity$ (both app_number_quantity) on register_lab_goods_turnover$turnover!
    -- Logical order was [period$, item$, warehouse$, receipt_quantity$, issue_quantity$].
    -- Physical order becomes [period$, item$, warehouse$, <dropped>, issue_quantity$, receipt_quantity$].
    ALTER TABLE "register_lab_goods_turnover$turnover" DROP COLUMN receipt_quantity$ CASCADE;
    ALTER TABLE "register_lab_goods_turnover$turnover" ADD COLUMN receipt_quantity$ app_number_quantity NOT NULL DEFAULT 0;
END $swap_ddl$;

-- Install REAL compiled balance & turnovers AFTER physical column swap using logical descriptors captured BEFORE swap!
\set generated_swapped `node src/test/postgres/check-b1p1-04-05-06.mjs --emit-swapped-sql`
:generated_swapped

DO $w2r06_attnum$
DECLARE
    v_user uuid;
    v_disc_bal text;
    v_disc_turn text;
    v_bal_id text;
    v_stock_id text;
    v_doc "app_document_order$_ref";
    v_gdoc "register_lab_goods_document$_ref";
    v_gitem "register_lab_goods_item$_ref";
    v_gwh "register_lab_goods_warehouse$_ref";
    v_pol text;
    v_prod text;
    v_wh text;
    v_qty numeric;
    v_amt numeric;
    v_rec_q numeric;
    v_iss_q numeric;
    v_rel_sql text;
    v_rel_bind jsonb;
    v_rel_exec text;
BEGIN
    SELECT id INTO STRICT v_user FROM a_auth_user WHERE dba AND email = '1@localhost';
    PERFORM set_config('r1.current_user_ref', v_user::text, true);
    SELECT discriminator INTO STRICT v_disc_bal FROM pg_temp.w2_compiled WHERE tag = 'lab_bal_swap';
    SELECT discriminator INTO STRICT v_disc_turn FROM pg_temp.w2_compiled WHERE tag = 'lab_turn_swap';
    SELECT id INTO STRICT v_stock_id FROM a_type_map WHERE type_name = 'register_lab_stock' AND t_typ = 't';
    v_bal_id := '5' || right(v_stock_id, 4);

    -- Confirm physical attnum order truly differs from logical order (warehouse$ < product$, issue < receipt)!
    ASSERT (SELECT attnum FROM pg_attribute WHERE attrelid = '"register_lab_stock$balance"'::regclass AND attname = 'warehouse$' AND NOT attisdropped)
         < (SELECT attnum FROM pg_attribute WHERE attrelid = '"register_lab_stock$balance"'::regclass AND attname = 'product$' AND NOT attisdropped),
        'Expected physical warehouse$ before product$ on register_lab_stock$balance';
    ASSERT (SELECT attnum FROM pg_attribute WHERE attrelid = '"register_lab_goods_turnover$turnover"'::regclass AND attname = 'issue_quantity$' AND NOT attisdropped)
         < (SELECT attnum FROM pg_attribute WHERE attrelid = '"register_lab_goods_turnover$turnover"'::regclass AND attname = 'receipt_quantity$' AND NOT attisdropped),
        'Expected physical issue_quantity$ before receipt_quantity$ on register_lab_goods_turnover$turnover';

    -- Replace movement-level RLS on register_lab_stock with projectable RLS so we test BOTH totals-tail AND fallback!
    FOR v_pol IN SELECT polname FROM pg_policy WHERE polrelid = 'register_lab_stock'::regclass LOOP
        EXECUTE format('DROP POLICY %I ON register_lab_stock', v_pol);
    END LOOP;
    CREATE POLICY w2r06_lab_stock_read ON register_lab_stock AS PERMISSIVE FOR SELECT TO r1_runtime
        USING ((SELECT a_current_user_ref()) IS NOT NULL);
    CALL a_call_conf_publish_balance_policies();

    SELECT ('00000000-0000-4000-8000-00000091' || right(id, 4))::"app_document_order$_ref"
      INTO STRICT v_doc FROM a_type_map WHERE type_name = 'app_document_order' AND t_typ = 't';
    DELETE FROM register_lab_stock;
    INSERT INTO register_lab_stock(period$, recorder$, rn$, active$, is_debit$, note$, product$, warehouse$, quantity$, amount$) VALUES
        ('2025-05-01 00:00:00', v_doc, 1, true, true, 'n1', 'PROD-ALPHA', 'WH-OMEGA', 77, 888),
        ('2025-05-05 00:00:00', v_doc, 2, true, true, 'n2', 'PROD-ALPHA', 'WH-OMEGA', 23, 112);
    -- Populate $balance directly to match (100, 1000) and sync a_type_field_map.attnum for relational plan!
    DELETE FROM "register_lab_stock$balance";
    INSERT INTO "register_lab_stock$balance"(period$, product$, warehouse$, quantity$, amount$) VALUES
        ('3999-11-01 00:00:00', 'PROD-ALPHA', 'WH-OMEGA', 100, 1000);
    UPDATE a_type_field_map fm
       SET attnum = a.attnum
      FROM pg_attribute a
     WHERE fm.owner_id = v_bal_id
       AND a.attrelid = '"register_lab_stock$balance"'::regclass
       AND a.attname = fm.field_name
       AND a.attnum > 0 AND NOT a.attisdropped;

    -- Test compiled balance (dated tail: May 4 -> 77/888, dated forward: May 2 -> 77/888) AND relational plan!
    SET LOCAL ROLE r1_runtime;
    EXECUTE format('SELECT product$, warehouse$, quantity$, amount$ FROM balance(NULL::register_lab_stock, timestamp ''2025-05-04 00:00:00''::sys_timestamp, TRUE::%I)', v_disc_bal)
      INTO STRICT v_prod, v_wh, v_qty, v_amt;
    ASSERT v_prod = 'PROD-ALPHA' AND v_wh = 'WH-OMEGA' AND v_qty = 77 AND v_amt = 888,
        format('W2R-06 compiled balance (tail) swapped columns: prod=%s wh=%s qty=%s amt=%s', v_prod, v_wh, v_qty, v_amt);

    EXECUTE format('SELECT product$, warehouse$, quantity$, amount$ FROM balance(NULL::register_lab_stock, timestamp ''2025-05-02 00:00:00''::sys_timestamp, TRUE::%I)', v_disc_bal)
      INTO STRICT v_prod, v_wh, v_qty, v_amt;
    ASSERT v_prod = 'PROD-ALPHA' AND v_wh = 'WH-OMEGA' AND v_qty = 77 AND v_amt = 888,
        format('W2R-06 compiled balance (forward) swapped columns: prod=%s wh=%s qty=%s amt=%s', v_prod, v_wh, v_qty, v_amt);
    RESET ROLE;

    SELECT out_sql, out_bindings INTO STRICT v_rel_sql, v_rel_bind
      FROM a_register_balance_relational_plan(v_bal_id, timestamp '2025-05-04 00:00:00', NULL::uuid, false, '{}'::jsonb, NULL::text);
    v_rel_exec := replace(v_rel_sql, '$2', quote_literal(v_rel_bind::text) || '::jsonb');
    SET LOCAL ROLE r1_runtime;
    EXECUTE format('SELECT (record_value).product$, (record_value).warehouse$, (record_value).quantity$, (record_value).amount$ FROM (%s) q', v_rel_exec)
      INTO STRICT v_prod, v_wh, v_qty, v_amt;
    ASSERT v_prod = 'PROD-ALPHA' AND v_wh = 'WH-OMEGA' AND v_qty = 77 AND v_amt = 888,
        format('W2R-06 relational balance swapped columns: prod=%s wh=%s qty=%s amt=%s', v_prod, v_wh, v_qty, v_amt);
    RESET ROLE;

    -- Also test compiled turnovers on register_lab_goods_turnover (receipt_quantity$=111 vs issue_quantity$=222)!
    SELECT ('00000000-0000-4000-8000-00000092' || right(id, 4))::"register_lab_goods_document$_ref"
      INTO STRICT v_gdoc FROM a_type_map WHERE type_name = 'register_lab_goods_document' AND t_typ = 't';
    SELECT ('00000000-0000-4000-8000-00000093' || right(id, 4))::"register_lab_goods_item$_ref"
      INTO STRICT v_gitem FROM a_type_map WHERE type_name = 'register_lab_goods_item' AND t_typ = 't';
    SELECT ('00000000-0000-4000-8000-00000094' || right(id, 4))::"register_lab_goods_warehouse$_ref"
      INTO STRICT v_gwh FROM a_type_map WHERE type_name = 'register_lab_goods_warehouse' AND t_typ = 't';
    DELETE FROM register_lab_goods_turnover;
    INSERT INTO register_lab_goods_turnover(period$, recorder$, rn$, active$, item$, warehouse$, receipt_quantity$, issue_quantity$) VALUES
        ('2025-05-03 10:00:00', v_gdoc, 1, true, v_gitem, v_gwh, 111, 222);

    SET LOCAL ROLE r1_runtime;
    EXECUTE format(
        'SELECT receipt_quantity$, issue_quantity$ FROM turnovers(NULL::register_lab_goods_turnover, timestamp ''2025-05-01''::sys_timestamp, timestamp ''2025-05-10''::sys_timestamp, TRUE::%I)',
        v_disc_turn
    ) INTO STRICT v_rec_q, v_iss_q;
    ASSERT v_rec_q = 111 AND v_iss_q = 222,
        format('W2R-06 compiled turnovers swapped same-type resources: receipt=%s issue=%s', v_rec_q, v_iss_q);
    RESET ROLE;

    RAISE NOTICE 'W2R-06 physical attnum order checks: ALL PASS (balance prod=%/wh=%, turnovers receipt=%/issue=%)', v_prod, v_wh, v_rec_q, v_iss_q;
END $w2r06_attnum$;

-- ============================================================================
-- 5. W2R-11: Verify compiled Balance calls a_register_balance_totals_eligible
--    strictly ONCE and a_register_balance_period at most ONCE per source
--    using pg_stat_xact_user_functions (early, late, V6, and NULL boundary).
-- ============================================================================
DO $w2r11_calls$
DECLARE
    v_user uuid;
    v_nth "bt_compare_warehouse$_ref" := '0199bb10-0002-7000-8000-0000000209f8'::uuid;
    v_sth "bt_compare_warehouse$_ref" := '0199bb10-0002-7000-8000-0000000309f8'::uuid;
    v_v6_sql text;
    v_v6_bal_fn regprocedure;
    v_v6_disc text;
    v_q2_bind jsonb;
    v_elig_oid oid := 'a_register_balance_totals_eligible(oid,oid)'::regprocedure;
    v_pref_oid oid := 'a_register_balance_period(oid,oid,timestamp without time zone,uuid,boolean)'::regprocedure;
    v_e0 bigint;
    v_p0 bigint;
    v_e1 bigint;
    v_p1 bigint;
    v_de_early bigint;
    v_dp_early bigint;
    v_de_late bigint;
    v_dp_late bigint;
    v_de_v6 bigint;
    v_dp_v6 bigint;
    v_de_null bigint;
    v_dp_null bigint;
    v_cnt bigint;
BEGIN
    SELECT id INTO STRICT v_user FROM a_auth_user WHERE dba AND email = '1@localhost';
    PERFORM set_config('r1.current_user_ref', v_user::text, true);
    SELECT source_sql INTO STRICT v_v6_sql FROM a_dynamic_view_map WHERE view_ref = '00000000-0000-0000-0000-000409fdffec';
    SELECT m.function_oid::regprocedure INTO STRICT v_v6_bal_fn
      FROM a_generated_register_function_map m
     WHERE m.view_ref = '00000000-0000-0000-0000-000409fdffec' AND m.function_name = 'balance';
    SELECT format_type(p.proargtypes[3], NULL) INTO STRICT v_v6_disc FROM pg_proc p WHERE p.oid = v_v6_bal_fn::oid;
    v_q2_bind := jsonb_build_object(
        'begin_period', '2025-04-01 00:00:00',
        'end_period', '2025-06-30 23:59:59',
        'warehouses', format('{%s,%s}', v_nth, v_sth)
    );

    SET LOCAL track_functions = 'all';
    SET LOCAL ROLE r1_runtime;

    -- 5a. Early dated Balance (2025-01-01): eligible=1, use_tail=1
    SELECT coalesce((SELECT calls FROM pg_stat_xact_user_functions WHERE funcid = v_elig_oid), 0),
           coalesce((SELECT calls FROM pg_stat_xact_user_functions WHERE funcid = v_pref_oid), 0)
      INTO v_e0, v_p0;
    EXECUTE format('SELECT count(*) FROM balance(NULL::bt_compare_stock, timestamp ''2025-01-01 00:00:00''::sys_timestamp, $1::"bt_compare_warehouse$_ref"[], TRUE::%s)', v_v6_disc)
      INTO v_cnt USING ARRAY[v_nth, v_sth];
    SELECT coalesce((SELECT calls FROM pg_stat_xact_user_functions WHERE funcid = v_elig_oid), 0),
           coalesce((SELECT calls FROM pg_stat_xact_user_functions WHERE funcid = v_pref_oid), 0)
      INTO v_e1, v_p1;
    v_de_early := v_e1 - v_e0;
    v_dp_early := v_p1 - v_p0;
    ASSERT v_de_early = 1 AND v_dp_early = 1,
        format('W2R-11 early Balance call counts mismatch: eligible=%s use_tail=%s', v_de_early, v_dp_early);

    -- 5b. Late dated Balance (2025-06-30): eligible=1, use_tail=1
    v_e0 := v_e1; v_p0 := v_p1;
    EXECUTE format('SELECT count(*) FROM balance(NULL::bt_compare_stock, timestamp ''2025-06-30 23:59:59''::sys_timestamp, $1::"bt_compare_warehouse$_ref"[], TRUE::%s)', v_v6_disc)
      INTO v_cnt USING ARRAY[v_nth, v_sth];
    SELECT coalesce((SELECT calls FROM pg_stat_xact_user_functions WHERE funcid = v_elig_oid), 0),
           coalesce((SELECT calls FROM pg_stat_xact_user_functions WHERE funcid = v_pref_oid), 0)
      INTO v_e1, v_p1;
    v_de_late := v_e1 - v_e0;
    v_dp_late := v_p1 - v_p0;
    ASSERT v_de_late = 1 AND v_dp_late = 1,
        format('W2R-11 late Balance call counts mismatch: eligible=%s use_tail=%s', v_de_late, v_dp_late);

    -- 5c. Full published V6 (Balance x Turnovers): eligible=1, use_tail=1
    v_e0 := v_e1; v_p0 := v_p1;
    EXECUTE format('SELECT count(*) FROM (%s) q',
        replace(v_v6_sql, '$2', quote_literal(v_q2_bind::text) || '::jsonb')) INTO v_cnt;
    SELECT coalesce((SELECT calls FROM pg_stat_xact_user_functions WHERE funcid = v_elig_oid), 0),
           coalesce((SELECT calls FROM pg_stat_xact_user_functions WHERE funcid = v_pref_oid), 0)
      INTO v_e1, v_p1;
    v_de_v6 := v_e1 - v_e0;
    v_dp_v6 := v_p1 - v_p0;
    ASSERT v_de_v6 = 1 AND v_dp_v6 = 1,
        format('W2R-11 V6 call counts mismatch: eligible=%s use_tail=%s', v_de_v6, v_dp_v6);

    -- 5d. Unbounded Balance(NULL): eligible=1, selector=1
    v_e0 := v_e1; v_p0 := v_p1;
    EXECUTE format('SELECT count(*) FROM balance(NULL::bt_compare_stock, NULL::sys_timestamp, $1::"bt_compare_warehouse$_ref"[], TRUE::%s)', v_v6_disc)
      INTO v_cnt USING ARRAY[v_nth, v_sth];
    SELECT coalesce((SELECT calls FROM pg_stat_xact_user_functions WHERE funcid = v_elig_oid), 0),
           coalesce((SELECT calls FROM pg_stat_xact_user_functions WHERE funcid = v_pref_oid), 0)
      INTO v_e1, v_p1;
    v_de_null := v_e1 - v_e0;
    v_dp_null := v_p1 - v_p0;
    ASSERT v_de_null = 1 AND v_dp_null = 1,
        format('W2R-11 Balance(NULL) call counts mismatch: eligible=%s use_tail=%s', v_de_null, v_dp_null);

    RESET ROLE;
    RESET track_functions;
    RAISE NOTICE 'W2R-11 call counts (eligible/use_tail): early=%/%, late=%/%, V6=%/%, NULL=%/%',
        v_de_early, v_dp_early, v_de_late, v_dp_late, v_de_v6, v_dp_v6, v_de_null, v_dp_null;
END $w2r11_calls$;

-- ============================================================================
-- 6. W2R-08, W2R-09, W2R-10 on rrw_stock (real compiled functions + relational
--    plan under active RLS):
--    - W2R-08: SECURITY INVOKER contract + 2-user/2-warehouse RLS history isolation
--    - W2R-09: 20,000 movements at ONE period$ + 1 totals row (boundary-aware plan)
--    - W2R-10: 4,000 rows of ONE (period$, recorder$) + 3 target-side rows
--              (strict > and < in Index Cond, Actual Rows = 3, Rows Removed = 0)
-- ============================================================================
DO $w2r_08_09_10$
DECLARE
    v_user_a uuid := '01a1f077-59ee-7683-8410-111111110001'::uuid;
    v_user_b uuid := '01a1f077-59ee-7683-8410-222222220001'::uuid;
    v_rrw_id text;
    v_rrw_bal_id text;
    v_doc_suffix text;
    v_disc_ts text;
    v_disc_boundary text;
    v_disc_pos text;
    v_pol text;
    v_pref_oid oid := 'a_register_balance_period(oid,oid,timestamp without time zone,uuid,boolean)'::regprocedure;
    v_pref_def text;
    v_before_1 boolean;
    v_before_2 boolean;
    v_before_3 boolean;
    v_before_4 boolean;
    v_after_1 boolean;
    v_after_2 boolean;
    v_after_3 boolean;
    v_after_4 boolean;
    v_b_feb boolean;
    v_b_dec boolean;
    v_at timestamp;
    v_usr uuid;
    v_rel_sql text;
    v_rel_bind jsonb;
    v_rel_exec text;
    v_diff bigint;
    v_plan jsonb;
    v_bal_loops numeric;
    v_bal_rows numeric;
    v_bal_buf numeric;
    v_mov_loops numeric;
    v_mov_rows numeric;
    v_mov_buf numeric;
    v_rem_filter numeric;
    v_idx_cond text;
    v_rel_idx_cond text;
    v_rel_idx_rows numeric;
    v_rel_rem_filter numeric;
    v_qty numeric;
    v_d1 uuid;
    v_d3 uuid;
    v_d19998 uuid;
    v_d20000 uuid;
    v_doc_mid uuid;
BEGIN
    SELECT id INTO STRICT v_rrw_id FROM a_type_map WHERE type_name = 'rrw_stock' AND t_typ = 't';
    v_rrw_bal_id := '5' || right(v_rrw_id, 4);
    SELECT right(id, 4) INTO STRICT v_doc_suffix FROM a_type_map WHERE type_name = 'rrw_document' AND t_typ = 't';
    SELECT discriminator INTO STRICT v_disc_ts FROM pg_temp.w2_compiled WHERE tag = 'rrw_bal_ts';
    SELECT discriminator INTO STRICT v_disc_boundary FROM pg_temp.w2_compiled WHERE tag = 'rrw_bal_boundary';
    SELECT discriminator INTO STRICT v_disc_pos FROM pg_temp.w2_compiled WHERE tag = 'rrw_bal_pos';

    -- ------------------------------------------------------------------------
    -- 6a. W2R-08: Published privileges/security contract & 2-warehouse isolation
    -- ------------------------------------------------------------------------
    v_pref_def := regexp_replace(pg_get_functiondef(v_pref_oid), '--[^\n]*', '', 'g');
    ASSERT (SELECT NOT prosecdef AND proparallel = 'r' FROM pg_proc WHERE oid = v_pref_oid),
        'W2R-08: a_register_balance_period must be SECURITY INVOKER and PARALLEL RESTRICTED';
    ASSERT has_function_privilege('r1_runtime', v_pref_oid, 'EXECUTE'),
        'W2R-08: r1_runtime must have EXECUTE on SECURITY INVOKER a_register_balance_period';
    ASSERT NOT has_function_privilege('public', v_pref_oid, 'EXECUTE'),
        'W2R-08: PUBLIC must NOT have EXECUTE on a_register_balance_period';
    ASSERT position('pg_statistic' IN v_pref_def) = 0 AND position('pg_stats' IN v_pref_def) = 0,
        'W2R-08/07: a_register_balance_period executable body must not read pg_statistic or pg_stats';

    FOR v_pol IN SELECT polname FROM pg_policy WHERE polrelid = 'rrw_stock'::regclass LOOP
        EXECUTE format('DROP POLICY %I ON rrw_stock', v_pol);
    END LOOP;
    EXECUTE format(
        'CREATE POLICY w2r08_wh_scope ON rrw_stock AS PERMISSIVE FOR SELECT TO r1_runtime USING (' ||
        '((SELECT a_current_user_ref()) = %L::a_auth_user_uuid AND warehouse$ = ''WH-A'') OR ' ||
        '((SELECT a_current_user_ref()) = %L::a_auth_user_uuid AND warehouse$ = ''WH-B''))',
        v_user_a, v_user_b
    );
    CALL a_call_conf_publish_balance_policies();
    ASSERT a_register_balance_totals_eligible('rrw_stock'::regclass, '"rrw_stock$balance"'::regclass) IS TRUE,
        'W2R-08: 2-user warehouse policy must be projectable onto rrw_stock$balance';

    DELETE FROM rrw_stock;
    -- Both WH-A and WH-B initially span Jan 1 .. Feb 28, 2025 (600 rows each).
    INSERT INTO rrw_stock(period$, recorder$, rn$, active$, is_debit$, warehouse$, quantity$)
    SELECT timestamp '2025-01-01 00:00:00' + make_interval(hours => g * 2),
           ('00000000-0000-4000-8000-0001' || lpad(g::text, 4, '0') || v_doc_suffix)::"rrw_document$_ref",
           1, true, (g % 4 <> 0), 'WH-A', (g % 5) + 1
      FROM generate_series(1, 600) AS g
    UNION ALL
    SELECT timestamp '2025-01-01 00:00:00' + make_interval(hours => g * 2),
           ('00000000-0000-4000-8000-0002' || lpad(g::text, 4, '0') || v_doc_suffix)::"rrw_document$_ref",
           1, true, (g % 3 <> 0), 'WH-B', (g % 7) + 1
      FROM generate_series(1, 600) AS g;
    CALL a_call_rebuild_register_auxiliary(v_rrw_id);
    ANALYZE rrw_stock;
    ANALYZE "rrw_stock$balance";

    SET LOCAL ROLE r1_runtime;
    PERFORM set_config('r1.current_user_ref', v_user_a::text, true);
    v_before_1 := (a_register_balance_period('rrw_stock'::regclass, '"rrw_stock$balance"'::regclass, timestamp '2025-01-10 00:00:00', NULL, false)).use_tail;
    v_before_2 := (a_register_balance_period('rrw_stock'::regclass, '"rrw_stock$balance"'::regclass, timestamp '2025-02-01 00:00:00', NULL, false)).use_tail;
    v_before_3 := (a_register_balance_period('rrw_stock'::regclass, '"rrw_stock$balance"'::regclass, timestamp '2025-02-15 00:00:00', NULL, false)).use_tail;
    v_before_4 := (a_register_balance_period('rrw_stock'::regclass, '"rrw_stock$balance"'::regclass, timestamp '2025-03-15 00:00:00', NULL, false)).use_tail;
    ASSERT v_before_1 IS TRUE AND v_before_2 IS TRUE AND v_before_3 IS TRUE AND v_before_4 IS TRUE,
        format('W2R-08 baseline decisions for user A unexpected: %s/%s/%s/%s', v_before_1, v_before_2, v_before_3, v_before_4);
    RESET ROLE;

    -- Mutate ONLY closed warehouse WH-B: add 5,000 movements spanning Mar..Dec 2025.
    INSERT INTO rrw_stock(period$, recorder$, rn$, active$, is_debit$, warehouse$, quantity$)
    SELECT timestamp '2025-03-01 00:00:00' + make_interval(mins => g * 80),
           ('00000000-0000-4000-8000-0003' || lpad(g::text, 4, '0') || v_doc_suffix)::"rrw_document$_ref",
           1, true, true, 'WH-B', 2
      FROM generate_series(1, 5000) AS g;
    CALL a_call_rebuild_register_auxiliary(v_rrw_id);
    ANALYZE rrw_stock;
    ANALYZE "rrw_stock$balance";

    -- User A's visible-history decisions MUST remain 100% identical despite 5,000 new rows in closed WH-B!
    SET LOCAL ROLE r1_runtime;
    PERFORM set_config('r1.current_user_ref', v_user_a::text, true);
    v_after_1 := (a_register_balance_period('rrw_stock'::regclass, '"rrw_stock$balance"'::regclass, timestamp '2025-01-10 00:00:00', NULL, false)).use_tail;
    v_after_2 := (a_register_balance_period('rrw_stock'::regclass, '"rrw_stock$balance"'::regclass, timestamp '2025-02-01 00:00:00', NULL, false)).use_tail;
    v_after_3 := (a_register_balance_period('rrw_stock'::regclass, '"rrw_stock$balance"'::regclass, timestamp '2025-02-15 00:00:00', NULL, false)).use_tail;
    v_after_4 := (a_register_balance_period('rrw_stock'::regclass, '"rrw_stock$balance"'::regclass, timestamp '2025-03-15 00:00:00', NULL, false)).use_tail;
    ASSERT v_after_1 = v_before_1 AND v_after_2 = v_before_2 AND v_after_3 = v_before_3 AND v_after_4 = v_before_4,
        format('W2R-08 RLS leak: mutating closed WH-B changed user A use_tail from %s/%s/%s/%s to %s/%s/%s/%s',
               v_before_1, v_before_2, v_before_3, v_before_4, v_after_1, v_after_2, v_after_3, v_after_4);

    -- A different visible history cannot change the calculated period.
    PERFORM set_config('r1.current_user_ref', v_user_b::text, true);
    v_b_feb := (a_register_balance_period('rrw_stock'::regclass, '"rrw_stock$balance"'::regclass, timestamp '2025-02-15 00:00:00', NULL, false)).use_tail;
    v_b_dec := (a_register_balance_period('rrw_stock'::regclass, '"rrw_stock$balance"'::regclass, timestamp '2025-12-01 00:00:00', NULL, false)).use_tail;
    ASSERT v_b_feb IS TRUE AND v_b_dec IS TRUE,
        format('W2R-08 user B own history evaluation mismatch: feb15=%s dec01=%s', v_b_feb, v_b_dec);
    RESET ROLE;

    -- Verify BOTH compiled balance AND relational plan match each user's visible movements (EXCEPT ALL 0/0)!
    FOREACH v_at IN ARRAY ARRAY[
        '2025-01-15 00:00:00'::timestamp,
        '2025-02-15 00:00:00'::timestamp,
        '2025-08-01 00:00:00'::timestamp
    ] LOOP
        SELECT out_sql, out_bindings INTO STRICT v_rel_sql, v_rel_bind
          FROM a_register_balance_relational_plan(v_rrw_bal_id, v_at, NULL::uuid, false, '{}'::jsonb, NULL::text);
        v_rel_exec := replace(v_rel_sql, '$2', quote_literal(v_rel_bind::text) || '::jsonb');
        FOREACH v_usr IN ARRAY ARRAY[v_user_a, v_user_b] LOOP
            SET LOCAL ROLE r1_runtime;
            PERFORM set_config('r1.current_user_ref', v_usr::text, true);
            EXECUTE format(
                $q$
                WITH rel AS (SELECT (record_value).warehouse$, (record_value).quantity$ FROM (%s) r),
                     cmp AS (SELECT warehouse$, quantity$ FROM balance(NULL::rrw_stock, $1::sys_timestamp, TRUE::%I)),
                     raw AS (
                         SELECT warehouse$,
                                sum(CASE WHEN is_debit$ THEN quantity$::numeric ELSE -(quantity$::numeric) END)::sys_integer AS quantity$
                           FROM rrw_stock WHERE active$ AND period$ < $1
                          GROUP BY warehouse$
                         HAVING sum(CASE WHEN is_debit$ THEN quantity$::numeric ELSE -(quantity$::numeric) END) <> 0
                     )
                SELECT (SELECT count(*) FROM (TABLE rel EXCEPT ALL TABLE raw) a)
                     + (SELECT count(*) FROM (TABLE raw EXCEPT ALL TABLE rel) b)
                     + (SELECT count(*) FROM (TABLE cmp EXCEPT ALL TABLE raw) c)
                     + (SELECT count(*) FROM (TABLE raw EXCEPT ALL TABLE cmp) d)
                $q$,
                v_rel_exec, v_disc_ts
            ) INTO v_diff USING v_at;
            ASSERT v_diff = 0, format('W2R-08 user=%s at=%s parity mismatch: diff=%s', v_usr, v_at, v_diff);
            RESET ROLE;
        END LOOP;
    END LOOP;
    RAISE NOTICE 'W2R-08 RLS isolation checks: ALL PASS (SECURITY INVOKER, userA invariant=%/%/%/%, userB feb=%/dec=%, 0/0 parity)',
        v_after_1, v_after_2, v_after_3, v_after_4, v_b_feb, v_b_dec;

    -- ------------------------------------------------------------------------
    -- 6b. W2R-09: 20,000 movements at ONE period$ + 1 totals row
    -- ------------------------------------------------------------------------
    DROP POLICY w2r08_wh_scope ON rrw_stock;
    CREATE POLICY w2r09_auth_read ON rrw_stock AS PERMISSIVE FOR SELECT TO r1_runtime
        USING ((SELECT a_current_user_ref()) IS NOT NULL);
    CALL a_call_conf_publish_balance_policies();

    -- Reset both heaps before each synthetic case. Dead totals from a larger
    -- preceding case otherwise count against the single-key buffer budget.
    TRUNCATE rrw_stock, "rrw_stock$balance";
    INSERT INTO rrw_stock(period$, recorder$, rn$, active$, is_debit$, warehouse$, quantity$)
    SELECT timestamp '2025-05-01 10:00:00',
           ('00000000-0000-4000-8000-' || lpad(g::text, 8, '0') || v_doc_suffix)::"rrw_document$_ref",
           1, true, true, 'BATCH-1', 1
      FROM generate_series(1, 20000) AS g;
    CALL a_call_rebuild_register_auxiliary(v_rrw_id);
    ANALYZE rrw_stock;
    ANALYZE "rrw_stock$balance";
    ASSERT (SELECT count(*) FROM "rrw_stock$balance") = 1 AND (SELECT quantity$ FROM "rrw_stock$balance") = 20000;

    v_d1     := ('00000000-0000-4000-8000-00000001' || v_doc_suffix)::uuid;
    v_d3     := ('00000000-0000-4000-8000-00000003' || v_doc_suffix)::uuid;
    v_d19998 := ('00000000-0000-4000-8000-00019998' || v_doc_suffix)::uuid;
    v_d20000 := ('00000000-0000-4000-8000-00020000' || v_doc_suffix)::uuid;

    CALL a_set_register_balance_totals(v_rrw_id,NULL,NULL,false);
    -- 6b-1. Balance(timestamp '2025-05-01 10:00:00') (Excluding): 0 rows, index checks empty range (0 mov rows, 0 bal loops)!
    SELECT out_sql, out_bindings INTO STRICT v_rel_sql, v_rel_bind
      FROM a_register_balance_relational_plan(v_rrw_bal_id, timestamp '2025-05-01 10:00:00', NULL::uuid, false, '{}'::jsonb, NULL::text);
    v_rel_exec := replace(v_rel_sql, '$2', quote_literal(v_rel_bind::text) || '::jsonb');
    SET LOCAL ROLE r1_runtime;
    PERFORM set_config('r1.current_user_ref', v_user_a::text, true);

    EXECUTE format('SELECT count(*) FROM balance(NULL::rrw_stock, timestamp ''2025-05-01 10:00:00''::sys_timestamp, TRUE::%I)', v_disc_ts) INTO v_diff;
    ASSERT v_diff = 0, format('W2R-09 compiled Balance(ts) expected 0 rows, got %s', v_diff);
    EXECUTE format('SELECT count(*) FROM (%s) r', v_rel_exec) INTO v_diff;
    ASSERT v_diff = 0, format('W2R-09 relational Balance(ts) expected 0 rows, got %s', v_diff);

    EXECUTE format('EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) SELECT * FROM balance(NULL::rrw_stock, timestamp ''2025-05-01 10:00:00''::sys_timestamp, TRUE::%I)', v_disc_ts) INTO v_plan;
    SELECT coalesce(sum((n->>'Actual Loops')::numeric), 0),
           coalesce(sum((n->>'Actual Rows')::numeric * (n->>'Actual Loops')::numeric), 0),
           coalesce(sum(coalesce((n->>'Shared Hit Blocks')::numeric, 0) + coalesce((n->>'Shared Read Blocks')::numeric, 0)), 0)
      INTO v_bal_loops, v_bal_rows, v_bal_buf
      FROM jsonb_path_query(v_plan, 'strict $.** ? (@."Relation Name" == "rrw_stock$balance" && @."Actual Loops" > 0)') nodes(n);
    SELECT coalesce(sum((n->>'Actual Loops')::numeric), 0),
           coalesce(sum((n->>'Actual Rows')::numeric * (n->>'Actual Loops')::numeric), 0),
           coalesce(sum(coalesce((n->>'Shared Hit Blocks')::numeric, 0) + coalesce((n->>'Shared Read Blocks')::numeric, 0)), 0)
      INTO v_mov_loops, v_mov_rows, v_mov_buf
      FROM jsonb_path_query(v_plan, 'strict $.** ? (@."Index Name" == "ri_09ec_period_rec" && @."Actual Loops" > 0)') nodes(n);
    ASSERT v_bal_loops = 0 AND v_mov_loops = 1 AND v_mov_rows = 0,
        format('W2R-09 compiled Balance(ts) must check empty index range (bal_loops=%s mov_loops=%s mov_rows=%s): %s', v_bal_loops, v_mov_loops, v_mov_rows, v_plan::text);
    RAISE NOTICE 'W2R-09 Balance(ts Excl) compiled: mov(rows=%, loops=%, buf=%), bal(rows=%, loops=%, buf=%)',
        v_mov_rows, v_mov_loops, v_mov_buf, v_bal_rows, v_bal_loops, v_bal_buf;

    EXECUTE 'EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ' || v_rel_exec INTO v_plan;
    SELECT coalesce(sum((n->>'Actual Loops')::numeric), 0),
           coalesce(sum((n->>'Actual Rows')::numeric * (n->>'Actual Loops')::numeric), 0),
           coalesce(sum(coalesce((n->>'Shared Hit Blocks')::numeric, 0) + coalesce((n->>'Shared Read Blocks')::numeric, 0)), 0)
      INTO v_bal_loops, v_bal_rows, v_bal_buf
      FROM jsonb_path_query(v_plan, 'strict $.** ? (@."Relation Name" == "rrw_stock$balance" && @."Actual Loops" > 0)') nodes(n);
    SELECT coalesce(sum((n->>'Actual Loops')::numeric), 0),
           coalesce(sum((n->>'Actual Rows')::numeric * (n->>'Actual Loops')::numeric), 0),
           coalesce(sum(coalesce((n->>'Shared Hit Blocks')::numeric, 0) + coalesce((n->>'Shared Read Blocks')::numeric, 0)), 0)
      INTO v_mov_loops, v_mov_rows, v_mov_buf
      FROM jsonb_path_query(v_plan, 'strict $.** ? (@."Index Name" == "ri_09ec_period_rec" && @."Actual Loops" > 0)') nodes(n);
    ASSERT v_bal_loops = 0 AND v_mov_loops = 1 AND v_mov_rows = 0,
        format('W2R-09 relational Balance(ts) must check empty index range (bal_loops=%s mov_loops=%s mov_rows=%s): %s', v_bal_loops, v_mov_loops, v_mov_rows, v_plan::text);
    RAISE NOTICE 'W2R-09 Balance(ts Excl) relational: mov(rows=%, loops=%, buf=%), bal(rows=%, loops=%, buf=%)',
        v_mov_rows, v_mov_loops, v_mov_buf, v_bal_rows, v_bal_loops, v_bal_buf;
    RESET ROLE;
    CALL a_set_register_balance_totals(v_rrw_id,NULL);

    -- 6b-2. Including date Boundary('2025-05-01 10:00:00', NULL, true): 20,000 via 1 totals row + 0 tail rows!
    SELECT out_sql, out_bindings INTO STRICT v_rel_sql, v_rel_bind
      FROM a_register_balance_relational_plan(v_rrw_bal_id, timestamp '2025-05-01 10:00:00', NULL::uuid, true, '{}'::jsonb, NULL::text);
    v_rel_exec := replace(v_rel_sql, '$2', quote_literal(v_rel_bind::text) || '::jsonb');
    SET LOCAL ROLE r1_runtime;
    EXECUTE format('SELECT quantity$ FROM balance(NULL::rrw_stock, ROW(''2025-05-01 10:00:00''::timestamp, NULL::uuid, true)::sys_register_boundary, TRUE::%I)', v_disc_boundary) INTO STRICT v_qty;
    ASSERT v_qty = 20000, format('W2R-09 compiled Including expected 20000, got %s', v_qty);
    EXECUTE format('SELECT (record_value).quantity$ FROM (%s) r', v_rel_exec) INTO STRICT v_qty;
    ASSERT v_qty = 20000, format('W2R-09 relational Including expected 20000, got %s', v_qty);

    EXECUTE format('EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) SELECT * FROM balance(NULL::rrw_stock, ROW(''2025-05-01 10:00:00''::timestamp, NULL::uuid, true)::sys_register_boundary, TRUE::%I)', v_disc_boundary) INTO v_plan;
    SELECT coalesce(sum((n->>'Actual Loops')::numeric), 0), coalesce(sum((n->>'Actual Rows')::numeric), 0),
           coalesce(sum(coalesce((n->>'Shared Hit Blocks')::numeric, 0) + coalesce((n->>'Shared Read Blocks')::numeric, 0)), 0)
      INTO v_bal_loops, v_bal_rows, v_bal_buf
      FROM jsonb_path_query(v_plan, 'strict $.** ? (@."Relation Name" == "rrw_stock$balance" && @."Actual Loops" > 0)') nodes(n);
    SELECT coalesce(sum((n->>'Actual Loops')::numeric), 0), coalesce(sum((n->>'Actual Rows')::numeric), 0),
           coalesce(sum(coalesce((n->>'Shared Hit Blocks')::numeric, 0) + coalesce((n->>'Shared Read Blocks')::numeric, 0)), 0)
      INTO v_mov_loops, v_mov_rows, v_mov_buf
      FROM jsonb_path_query(v_plan, 'strict $.** ? (@."Index Name" == "ri_09ec_period_rec" && @."Actual Loops" > 0)') nodes(n);
    ASSERT v_bal_loops = 1 AND v_bal_rows = 1 AND v_mov_loops = 1 AND v_mov_rows = 0,
        format('W2R-09 compiled Including must read 1 totals + 0 tail rows (bal=%s/%s mov=%s/%s)', v_bal_rows, v_bal_loops, v_mov_rows, v_mov_loops);
    RAISE NOTICE 'W2R-09 Boundary(ts Incl) compiled: mov(rows=%, loops=%, buf=%), bal(rows=%, loops=%, buf=%)',
        v_mov_rows, v_mov_loops, v_mov_buf, v_bal_rows, v_bal_loops, v_bal_buf;

    EXECUTE 'EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ' || v_rel_exec INTO v_plan;
    SELECT coalesce(sum((n->>'Actual Loops')::numeric), 0), coalesce(sum((n->>'Actual Rows')::numeric), 0),
           coalesce(sum(coalesce((n->>'Shared Hit Blocks')::numeric, 0) + coalesce((n->>'Shared Read Blocks')::numeric, 0)), 0)
      INTO v_bal_loops, v_bal_rows, v_bal_buf
      FROM jsonb_path_query(v_plan, 'strict $.** ? (@."Relation Name" == "rrw_stock$balance" && @."Actual Loops" > 0)') nodes(n);
    SELECT coalesce(sum((n->>'Actual Loops')::numeric), 0), coalesce(sum((n->>'Actual Rows')::numeric), 0),
           coalesce(sum(coalesce((n->>'Shared Hit Blocks')::numeric, 0) + coalesce((n->>'Shared Read Blocks')::numeric, 0)), 0)
      INTO v_mov_loops, v_mov_rows, v_mov_buf
      FROM jsonb_path_query(v_plan, 'strict $.** ? (@."Index Name" == "ri_09ec_period_rec" && @."Actual Loops" > 0)') nodes(n);
    ASSERT v_bal_loops = 1 AND v_bal_rows = 1 AND v_mov_loops = 1 AND v_mov_rows = 0,
        format('W2R-09 relational Including must read 1 totals + 0 tail rows (bal=%s/%s mov=%s/%s)', v_bal_rows, v_bal_loops, v_mov_rows, v_mov_loops);
    RAISE NOTICE 'W2R-09 Boundary(ts Incl) relational: mov(rows=%, loops=%, buf=%), bal(rows=%, loops=%, buf=%)',
        v_mov_rows, v_mov_loops, v_mov_buf, v_bal_rows, v_bal_loops, v_bal_buf;
    RESET ROLE;

    CALL a_set_register_balance_totals(v_rrw_id,NULL,NULL,false);
    -- 6b-3. Start of batch: d_1 Excl (0 rows, 0 mov, 0 bal) & d_3 Excl (qty=2, 2 mov, 0 bal)
    SELECT out_sql, out_bindings INTO STRICT v_rel_sql, v_rel_bind
      FROM a_register_balance_relational_plan(v_rrw_bal_id, timestamp '2025-05-01 10:00:00', v_d3, false, '{}'::jsonb, NULL::text);
    v_rel_exec := replace(v_rel_sql, '$2', quote_literal(v_rel_bind::text) || '::jsonb');
    SET LOCAL ROLE r1_runtime;
    EXECUTE format('SELECT count(*) FROM balance(NULL::rrw_stock, ROW(''2025-05-01 10:00:00''::timestamp, %L::uuid)::sys_register_document_position, TRUE::%I)', v_d1, v_disc_pos) INTO v_diff;
    ASSERT v_diff = 0;
    EXECUTE format('SELECT quantity$ FROM balance(NULL::rrw_stock, ROW(''2025-05-01 10:00:00''::timestamp, %L::uuid)::sys_register_document_position, TRUE::%I)', v_d3, v_disc_pos) INTO STRICT v_qty;
    ASSERT v_qty = 2, format('W2R-09 compiled start d_3 Excl expected 2, got %s', v_qty);
    EXECUTE format('SELECT (record_value).quantity$ FROM (%s) r', v_rel_exec) INTO STRICT v_qty;
    ASSERT v_qty = 2, format('W2R-09 relational start d_3 Excl expected 2, got %s', v_qty);

    EXECUTE format('EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) SELECT * FROM balance(NULL::rrw_stock, ROW(''2025-05-01 10:00:00''::timestamp, %L::uuid)::sys_register_document_position, TRUE::%I)', v_d3, v_disc_pos) INTO v_plan;
    SELECT coalesce(sum((n->>'Actual Loops')::numeric), 0) INTO v_bal_loops
      FROM jsonb_path_query(v_plan, 'strict $.** ? (@."Relation Name" == "rrw_stock$balance" && @."Actual Loops" > 0)') nodes(n);
    SELECT coalesce(sum((n->>'Actual Rows')::numeric), 0), coalesce(sum((n->>'Actual Loops')::numeric), 0),
           coalesce(sum(coalesce((n->>'Shared Hit Blocks')::numeric, 0) + coalesce((n->>'Shared Read Blocks')::numeric, 0)), 0)
      INTO v_mov_rows, v_mov_loops, v_mov_buf
      FROM jsonb_path_query(v_plan, 'strict $.** ? (@."Index Name" == "ri_09ec_period_rec" && @."Actual Loops" > 0)') nodes(n);
    ASSERT v_bal_loops = 0 AND v_mov_rows = 2,
        format('W2R-09 compiled start d_3 must read 2 mov rows and 0 totals (bal_loops=%s mov_rows=%s)', v_bal_loops, v_mov_rows);
    RAISE NOTICE 'W2R-09 Start PointInTime(d_3 Excl) compiled: mov(rows=%, loops=%, buf=%), bal_loops=%',
        v_mov_rows, v_mov_loops, v_mov_buf, v_bal_loops;

    EXECUTE 'EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ' || v_rel_exec INTO v_plan;
    SELECT coalesce(sum((n->>'Actual Loops')::numeric), 0) INTO v_bal_loops
      FROM jsonb_path_query(v_plan, 'strict $.** ? (@."Relation Name" == "rrw_stock$balance" && @."Actual Loops" > 0)') nodes(n);
    SELECT coalesce(sum((n->>'Actual Rows')::numeric), 0), coalesce(sum((n->>'Actual Loops')::numeric), 0),
           coalesce(sum(coalesce((n->>'Shared Hit Blocks')::numeric, 0) + coalesce((n->>'Shared Read Blocks')::numeric, 0)), 0)
      INTO v_mov_rows, v_mov_loops, v_mov_buf
      FROM jsonb_path_query(v_plan, 'strict $.** ? (@."Index Name" == "ri_09ec_period_rec" && @."Actual Loops" > 0)') nodes(n);
    ASSERT v_bal_loops = 0 AND v_mov_rows = 2,
        format('W2R-09 relational start d_3 must read 2 mov rows and 0 totals (bal_loops=%s mov_rows=%s)', v_bal_loops, v_mov_rows);
    RAISE NOTICE 'W2R-09 Start PointInTime(d_3 Excl) relational: mov(rows=%, loops=%, buf=%), bal_loops=%',
        v_mov_rows, v_mov_loops, v_mov_buf, v_bal_loops;
    RESET ROLE;
    CALL a_set_register_balance_totals(v_rrw_id,NULL);

    -- 6b-4. End of batch: d_20000 Incl (qty=20000, 1 bal + 0 mov) & d_19998 Incl (qty=19998, 1 bal + 2 mov)
    SELECT out_sql, out_bindings INTO STRICT v_rel_sql, v_rel_bind
      FROM a_register_balance_relational_plan(v_rrw_bal_id, timestamp '2025-05-01 10:00:00', v_d19998, true, '{}'::jsonb, NULL::text);
    v_rel_exec := replace(v_rel_sql, '$2', quote_literal(v_rel_bind::text) || '::jsonb');
    SET LOCAL ROLE r1_runtime;
    EXECUTE format('SELECT quantity$ FROM balance(NULL::rrw_stock, ROW(''2025-05-01 10:00:00''::timestamp, %L::uuid, true)::sys_register_boundary, TRUE::%I)', v_d20000, v_disc_boundary) INTO STRICT v_qty;
    ASSERT v_qty = 20000;
    EXECUTE format('SELECT quantity$ FROM balance(NULL::rrw_stock, ROW(''2025-05-01 10:00:00''::timestamp, %L::uuid, true)::sys_register_boundary, TRUE::%I)', v_d19998, v_disc_boundary) INTO STRICT v_qty;
    ASSERT v_qty = 19998, format('W2R-09 compiled end d_19998 Incl expected 19998, got %s', v_qty);
    EXECUTE format('SELECT (record_value).quantity$ FROM (%s) r', v_rel_exec) INTO STRICT v_qty;
    ASSERT v_qty = 19998, format('W2R-09 relational end d_19998 Incl expected 19998, got %s', v_qty);

    EXECUTE format('EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) SELECT * FROM balance(NULL::rrw_stock, ROW(''2025-05-01 10:00:00''::timestamp, %L::uuid, true)::sys_register_boundary, TRUE::%I)', v_d19998, v_disc_boundary) INTO v_plan;
    SELECT coalesce(sum((n->>'Actual Loops')::numeric), 0), coalesce(sum((n->>'Actual Rows')::numeric), 0),
           coalesce(sum(coalesce((n->>'Shared Hit Blocks')::numeric, 0) + coalesce((n->>'Shared Read Blocks')::numeric, 0)), 0)
      INTO v_bal_loops, v_bal_rows, v_bal_buf
      FROM jsonb_path_query(v_plan, 'strict $.** ? (@."Relation Name" == "rrw_stock$balance" && @."Actual Loops" > 0)') nodes(n);
    SELECT coalesce(sum((n->>'Actual Loops')::numeric), 0), coalesce(sum((n->>'Actual Rows')::numeric), 0),
           coalesce(sum(coalesce((n->>'Shared Hit Blocks')::numeric, 0) + coalesce((n->>'Shared Read Blocks')::numeric, 0)), 0)
      INTO v_mov_loops, v_mov_rows, v_mov_buf
      FROM jsonb_path_query(v_plan, 'strict $.** ? (@."Index Name" == "ri_09ec_period_rec" && @."Actual Loops" > 0)') nodes(n);
    ASSERT v_bal_loops = 1 AND v_bal_rows = 1 AND v_mov_rows = 2,
        format('W2R-09 compiled end d_19998 must read 1 totals + 2 tail rows (bal=%s/%s mov=%s/%s)', v_bal_rows, v_bal_loops, v_mov_rows, v_mov_loops);
    RAISE NOTICE 'W2R-09 End Boundary(d_19998 Incl) compiled: mov(rows=%, loops=%, buf=%), bal(rows=%, loops=%, buf=%)',
        v_mov_rows, v_mov_loops, v_mov_buf, v_bal_rows, v_bal_loops, v_bal_buf;

    EXECUTE 'EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ' || v_rel_exec INTO v_plan;
    SELECT coalesce(sum((n->>'Actual Loops')::numeric), 0), coalesce(sum((n->>'Actual Rows')::numeric), 0),
           coalesce(sum(coalesce((n->>'Shared Hit Blocks')::numeric, 0) + coalesce((n->>'Shared Read Blocks')::numeric, 0)), 0)
      INTO v_bal_loops, v_bal_rows, v_bal_buf
      FROM jsonb_path_query(v_plan, 'strict $.** ? (@."Relation Name" == "rrw_stock$balance" && @."Actual Loops" > 0)') nodes(n);
    SELECT coalesce(sum((n->>'Actual Loops')::numeric), 0), coalesce(sum((n->>'Actual Rows')::numeric), 0),
           coalesce(sum(coalesce((n->>'Shared Hit Blocks')::numeric, 0) + coalesce((n->>'Shared Read Blocks')::numeric, 0)), 0)
      INTO v_mov_loops, v_mov_rows, v_mov_buf
      FROM jsonb_path_query(v_plan, 'strict $.** ? (@."Index Name" == "ri_09ec_period_rec" && @."Actual Loops" > 0)') nodes(n);
    ASSERT v_bal_loops = 1 AND v_bal_rows = 1 AND v_mov_rows = 2,
        format('W2R-09 relational end d_19998 must read 1 totals + 2 tail rows (bal=%s/%s mov=%s/%s)', v_bal_rows, v_bal_loops, v_mov_rows, v_mov_loops);
    RAISE NOTICE 'W2R-09 End Boundary(d_19998 Incl) relational: mov(rows=%, loops=%, buf=%), bal(rows=%, loops=%, buf=%)',
        v_mov_rows, v_mov_loops, v_mov_buf, v_bal_rows, v_bal_loops, v_bal_buf;
    RESET ROLE;

    -- ------------------------------------------------------------------------
    -- 6c. W2R-10: Single document with 4,000 rows of ONE (period$, recorder$)
    --     + 3 rows before + 3 rows after in the SAME second under active RLS!
    --     Both tail Including (strict >) and forward Excluding (strict <) must
    --     read EXACTLY 3 index rows with 0 Rows Removed by Filter.
    -- ------------------------------------------------------------------------
    v_doc_mid := ('00000000-0000-4000-8000-00050000' || v_doc_suffix)::uuid;
    TRUNCATE rrw_stock, "rrw_stock$balance";
    -- 3 rows before doc_mid (sum = 30)
    INSERT INTO rrw_stock(period$, recorder$, rn$, active$, is_debit$, warehouse$, quantity$)
    SELECT timestamp '2025-05-10 12:00:00',
           ('00000000-0000-4000-8000-0001000' || g::text || v_doc_suffix)::"rrw_document$_ref",
           1, true, true, 'SINGLE-DOC', 10
      FROM generate_series(1, 3) AS g;
    -- 4,000 rows of ONE (period$, recorder$) = (2025-05-10 12:00:00, v_doc_mid) (sum = 4000)
    INSERT INTO rrw_stock(period$, recorder$, rn$, active$, is_debit$, warehouse$, quantity$)
    SELECT timestamp '2025-05-10 12:00:00', v_doc_mid::"rrw_document$_ref", g, true, true, 'SINGLE-DOC', 1
      FROM generate_series(1, 4000) AS g;
    -- 3 rows after doc_mid (sum = 300)
    INSERT INTO rrw_stock(period$, recorder$, rn$, active$, is_debit$, warehouse$, quantity$)
    SELECT timestamp '2025-05-10 12:00:00',
           ('00000000-0000-4000-8000-0009000' || g::text || v_doc_suffix)::"rrw_document$_ref",
           1, true, true, 'SINGLE-DOC', 100
      FROM generate_series(1, 3) AS g;
    CALL a_call_rebuild_register_auxiliary(v_rrw_id);
    ANALYZE rrw_stock;
    ANALYZE "rrw_stock$balance";
    ASSERT (SELECT quantity$ FROM "rrw_stock$balance" WHERE warehouse$ = 'SINGLE-DOC') = 4330;

    -- 6c-1. Tail Including (strict >): expected balance 4030, index reads 3 rows, 0 filtered!
    SELECT out_sql, out_bindings INTO STRICT v_rel_sql, v_rel_bind
      FROM a_register_balance_relational_plan(v_rrw_bal_id, timestamp '2025-05-10 12:00:00', v_doc_mid, true, '{}'::jsonb, NULL::text);
    v_rel_exec := replace(v_rel_sql, '$2', quote_literal(v_rel_bind::text) || '::jsonb');
    SET LOCAL ROLE r1_runtime;
    EXECUTE format('EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) SELECT * FROM balance(NULL::rrw_stock, ROW(''2025-05-10 12:00:00''::timestamp, %L::uuid, true)::sys_register_boundary, TRUE::%I)', v_doc_mid, v_disc_boundary) INTO v_plan;
    SELECT string_agg(n->>'Index Cond', ' | '), coalesce(sum((n->>'Actual Rows')::numeric), -1)
      INTO v_idx_cond, v_mov_rows
      FROM jsonb_path_query(v_plan, 'strict $.** ? (@."Index Name" == "ri_09ec_period_rec" && @."Actual Loops" > 0)') nodes(n);
    SELECT coalesce(sum((n->>'Rows Removed by Filter')::numeric), 0) INTO v_rem_filter
      FROM jsonb_path_query(v_plan, 'strict $.** ? (@."Relation Name" == "rrw_stock" && @."Actual Loops" > 0)') nodes(n);
    ASSERT v_idx_cond LIKE '%> ROW(%' AND v_mov_rows = 3 AND v_rem_filter = 0,
        format('W2R-10 compiled tail Including failed (cond=%s rows=%s rem=%s): %s', v_idx_cond, v_mov_rows, v_rem_filter, v_plan::text);

    EXECUTE 'EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ' || v_rel_exec INTO v_plan;
    SELECT string_agg(n->>'Index Cond', ' | '), coalesce(sum((n->>'Actual Rows')::numeric), -1)
      INTO v_rel_idx_cond, v_rel_idx_rows
      FROM jsonb_path_query(v_plan, 'strict $.** ? (@."Index Name" == "ri_09ec_period_rec" && @."Actual Loops" > 0)') nodes(n);
    SELECT coalesce(sum((n->>'Rows Removed by Filter')::numeric), 0) INTO v_rel_rem_filter
      FROM jsonb_path_query(v_plan, 'strict $.** ? (@."Relation Name" == "rrw_stock" && @."Actual Loops" > 0)') nodes(n);
    ASSERT v_rel_idx_cond LIKE '%> ROW(%' AND v_rel_idx_rows = 3 AND v_rel_rem_filter = 0,
        format('W2R-10 relational tail Including failed (cond=%s rows=%s rem=%s)', v_rel_idx_cond, v_rel_idx_rows, v_rel_rem_filter);

    EXECUTE format(
        $q$
        WITH rel AS (SELECT (record_value).warehouse$, (record_value).quantity$ FROM (%s) r),
             cmp AS (SELECT warehouse$, quantity$ FROM balance(NULL::rrw_stock, ROW('2025-05-10 12:00:00'::timestamp, %L::uuid, true)::sys_register_boundary, TRUE::%I)),
             raw AS (
                 SELECT warehouse$, sum(CASE WHEN is_debit$ THEN quantity$::numeric ELSE -(quantity$::numeric) END)::sys_integer AS quantity$
                   FROM rrw_stock WHERE active$ AND (period$, recorder$) <= (timestamp '2025-05-10 12:00:00', %L::"rrw_document$_ref")
                  GROUP BY warehouse$
                 HAVING sum(CASE WHEN is_debit$ THEN quantity$::numeric ELSE -(quantity$::numeric) END) <> 0
             )
        SELECT (SELECT count(*) FROM (TABLE rel EXCEPT ALL TABLE raw) a)
             + (SELECT count(*) FROM (TABLE raw EXCEPT ALL TABLE rel) b)
             + (SELECT count(*) FROM (TABLE cmp EXCEPT ALL TABLE raw) c)
             + (SELECT count(*) FROM (TABLE raw EXCEPT ALL TABLE cmp) d)
        $q$,
        v_rel_exec, v_doc_mid, v_disc_boundary, v_doc_mid
    ) INTO v_diff;
    ASSERT v_diff = 0, format('W2R-10 tail Including EXCEPT ALL mismatch: %s', v_diff);
    RAISE NOTICE 'W2R-10 4000-row single-doc Tail Including (>): compiled(rows=%, rem=%, cond=%) vs relational(rows=%, rem=%, cond=%)',
        v_mov_rows, v_rem_filter, v_idx_cond, v_rel_idx_rows, v_rel_rem_filter, v_rel_idx_cond;
    RESET ROLE;

    CALL a_set_register_balance_totals(v_rrw_id,NULL,NULL,false);
    -- 6c-2. Forward Excluding (strict <): expected balance 30, index reads 3 rows, 0 filtered!
    SELECT out_sql, out_bindings INTO STRICT v_rel_sql, v_rel_bind
      FROM a_register_balance_relational_plan(v_rrw_bal_id, timestamp '2025-05-10 12:00:00', v_doc_mid, false, '{}'::jsonb, NULL::text);
    v_rel_exec := replace(v_rel_sql, '$2', quote_literal(v_rel_bind::text) || '::jsonb');
    SET LOCAL ROLE r1_runtime;
    EXECUTE format('EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) SELECT * FROM balance(NULL::rrw_stock, ROW(''2025-05-10 12:00:00''::timestamp, %L::uuid, false)::sys_register_boundary, TRUE::%I)', v_doc_mid, v_disc_boundary) INTO v_plan;
    SELECT string_agg(n->>'Index Cond', ' | '), coalesce(sum((n->>'Actual Rows')::numeric), -1)
      INTO v_idx_cond, v_mov_rows
      FROM jsonb_path_query(v_plan, 'strict $.** ? (@."Index Name" == "ri_09ec_period_rec" && @."Actual Loops" > 0)') nodes(n);
    SELECT coalesce(sum((n->>'Rows Removed by Filter')::numeric), 0) INTO v_rem_filter
      FROM jsonb_path_query(v_plan, 'strict $.** ? (@."Relation Name" == "rrw_stock" && @."Actual Loops" > 0)') nodes(n);
    ASSERT v_idx_cond LIKE '%< ROW(%' AND v_mov_rows = 3 AND v_rem_filter = 0,
        format('W2R-10 compiled forward Excluding failed (cond=%s rows=%s rem=%s): %s', v_idx_cond, v_mov_rows, v_rem_filter, v_plan::text);

    EXECUTE 'EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ' || v_rel_exec INTO v_plan;
    SELECT string_agg(n->>'Index Cond', ' | '), coalesce(sum((n->>'Actual Rows')::numeric), -1)
      INTO v_rel_idx_cond, v_rel_idx_rows
      FROM jsonb_path_query(v_plan, 'strict $.** ? (@."Index Name" == "ri_09ec_period_rec" && @."Actual Loops" > 0)') nodes(n);
    SELECT coalesce(sum((n->>'Rows Removed by Filter')::numeric), 0) INTO v_rel_rem_filter
      FROM jsonb_path_query(v_plan, 'strict $.** ? (@."Relation Name" == "rrw_stock" && @."Actual Loops" > 0)') nodes(n);
    ASSERT v_rel_idx_cond LIKE '%< ROW(%' AND v_rel_idx_rows = 3 AND v_rel_rem_filter = 0,
        format('W2R-10 relational forward Excluding failed (cond=%s rows=%s rem=%s)', v_rel_idx_cond, v_rel_idx_rows, v_rel_rem_filter);

    EXECUTE format(
        $q$
        WITH rel AS (SELECT (record_value).warehouse$, (record_value).quantity$ FROM (%s) r),
             cmp AS (SELECT warehouse$, quantity$ FROM balance(NULL::rrw_stock, ROW('2025-05-10 12:00:00'::timestamp, %L::uuid, false)::sys_register_boundary, TRUE::%I)),
             pos AS (SELECT warehouse$, quantity$ FROM balance(NULL::rrw_stock, ROW('2025-05-10 12:00:00'::timestamp, %L::uuid)::sys_register_document_position, TRUE::%I)),
             raw AS (
                 SELECT warehouse$, sum(CASE WHEN is_debit$ THEN quantity$::numeric ELSE -(quantity$::numeric) END)::sys_integer AS quantity$
                   FROM rrw_stock WHERE active$ AND (period$, recorder$) < (timestamp '2025-05-10 12:00:00', %L::"rrw_document$_ref")
                  GROUP BY warehouse$
                 HAVING sum(CASE WHEN is_debit$ THEN quantity$::numeric ELSE -(quantity$::numeric) END) <> 0
             )
        SELECT (SELECT count(*) FROM (TABLE rel EXCEPT ALL TABLE raw) a)
             + (SELECT count(*) FROM (TABLE raw EXCEPT ALL TABLE rel) b)
             + (SELECT count(*) FROM (TABLE cmp EXCEPT ALL TABLE raw) c)
             + (SELECT count(*) FROM (TABLE raw EXCEPT ALL TABLE cmp) d)
             + (SELECT count(*) FROM (TABLE pos EXCEPT ALL TABLE raw) e)
             + (SELECT count(*) FROM (TABLE raw EXCEPT ALL TABLE pos) f)
        $q$,
        v_rel_exec, v_doc_mid, v_disc_boundary, v_doc_mid, v_disc_pos, v_doc_mid
    ) INTO v_diff;
    ASSERT v_diff = 0, format('W2R-10 forward Excluding EXCEPT ALL mismatch: %s', v_diff);
    RAISE NOTICE 'W2R-10 4000-row single-doc Forward Excluding (<): compiled(rows=%, rem=%, cond=%) vs relational(rows=%, rem=%, cond=%)',
        v_mov_rows, v_rem_filter, v_idx_cond, v_rel_idx_rows, v_rel_rem_filter, v_rel_idx_cond;
    RESET ROLE;
    CALL a_set_register_balance_totals(v_rrw_id,NULL);
END $w2r_08_09_10$;

-- ============================================================================
-- 7. W2R-14, W2R-15, W2R-16:
--    - W2R-14: Empty mandatory positive list short-circuits BEFORE use_tail
--              with zero movement/totals scans in V6, prepared generic balance,
--              and relational planner; NOT IN & OR parity verified.
--    - W2R-15: No movement probes in the period selector:
--              0 Seq Scan on dev_p1 (2025-03-31) and O(1) bounded work across
--              4,000 and 40,000 inactive June movements.
--    - W2R-16: Single-timestamp skewed recorder distribution (300 / 30,000 / 3
--              and symmetric 30,000 / 3 / 300): reads 300 rows on Excluding,
--              3 rows + 1 totals on Including, strict Index Cond, EXCEPT ALL 0/0.
--    - W2R-17: Multi-day skewed batch (1 extra row on adjacent day): both paths
--              read the configured 301-row side with strict Index Cond, EXCEPT ALL 0/0.
--    - W2R-18 / W2R-21: OR of two positive IN lists through ONE prepared generic plan
--              (generic_plans=4, custom_plans=0): 0 rows, 0 helpers, 0/0/0/0 scans when both
--              empty; all 4 empty/non-empty combinations verified via two-way EXCEPT ALL 0/0.
--    - W2R-20: Short tail over large totals table (dev_p1 03:45 = 255 tail, dev_p1 03:30 = 261
--              tail over 17,548 totals, and synthetic 80,000 fwd / 4,200 totals / 300 tail):
--              both paths use the tail without probing movements to choose the period.
--    - W2R-24: Large boundary document with current totals (80,000+4,097+3,000)
--              and unique keys without current totals (4,200+1+2,000).
--    - W2R-26: Disjoint UUIDv7 recorder groups with large gap (1 early + 4,800 late at one
--              timestamp): compare UUIDs directly without bigint arithmetic for both
--              Boundary(Incl/Excl) and DocumentPosition (4,501 / 4,500), EXCEPT ALL 0/0.
-- ============================================================================
DO $w2r_14_15_16$
DECLARE
    v_user uuid;
    v_nth "bt_compare_warehouse$_ref" := '0199bb10-0002-7000-8000-0000000209f8'::uuid;
    v_sth "bt_compare_warehouse$_ref" := '0199bb10-0002-7000-8000-0000000309f8'::uuid;
    v_sku "bt_compare_sku$_ref";
    v_bal_id text;
    v_wh_fid text;
    v_v6_sql text;
    v_v6_bal_fn regprocedure;
    v_v6_disc text;
    v_disc_not_in text;
    v_disc_or_list text;
    v_disc_or_two_lists text;
    v_disc_bt_bnd_all text;
    v_stock_idx_name text;
    v_disc_rrw_ts text;
    v_disc_rrw_bnd text;
    v_disc_rrw_pos text;
    v_rrw_id text;
    v_rrw_bal_id text;
    v_doc_suffix text;
    v_stock_oid oid := 'bt_compare_stock'::regclass;
    v_stock_bal_oid oid := '"bt_compare_stock$balance"'::regclass;
    v_rrw_oid oid := 'rrw_stock'::regclass;
    v_rrw_bal_oid oid := '"rrw_stock$balance"'::regclass;
    v_elig_oid oid := 'a_register_balance_totals_eligible(oid,oid)'::regprocedure;
    v_pref_oid oid := 'a_register_balance_period(oid,oid,timestamp without time zone,uuid,boolean)'::regprocedure;
    v_e0 bigint; v_p0 bigint; v_e1 bigint; v_p1 bigint;
    v_ms0 bigint; v_mt0 bigint; v_mi0 bigint; v_mf0 bigint;
    v_bs0 bigint; v_bt0 bigint; v_bi0 bigint; v_bf0 bigint;
    v_ms1 bigint; v_mt1 bigint; v_mi1 bigint; v_mf1 bigint;
    v_bs1 bigint; v_bt1 bigint; v_bi1 bigint; v_bf1 bigint;
    v_cnt bigint;
    v_cnt0 bigint;
    v_cnt1 bigint;
    v_cnt2 bigint;
    v_gen_plans bigint;
    v_cust_plans bigint;
    v_diff bigint;
    v_rel_sql text;
    v_rel_bind jsonb;
    v_rel_exec text;
    v_empty_bind jsonb;
    v_plan jsonb;
    v_pref boolean;
    v_size integer;
    v_pref_buf numeric;
    v_pref_ms numeric;
    v_cmp_buf numeric;
    v_cmp_ms numeric;
    v_rel_buf numeric;
    v_rel_ms numeric;
    v_bal_loops numeric;
    v_bal_rows numeric;
    v_rel_bal_rows numeric;
    v_mov_rows numeric;
    v_rem_filter numeric;
    v_idx_cond text;
    v_rel_mov_rows numeric;
    v_rel_rem_filter numeric;
    v_rel_idx_cond text;
    v_d1 uuid;
    v_d2 uuid;
    v_d3 uuid;
    v_d_adj uuid;
    v_qty_cmp bigint;
    v_qty_rel bigint;
BEGIN
    SELECT id INTO STRICT v_user FROM a_auth_user WHERE dba AND email = '1@localhost';
    PERFORM set_config('r1.current_user_ref', v_user::text, true);
    SELECT id INTO STRICT v_bal_id FROM a_type_map WHERE type_name = 'bt_compare_stock$balance' AND t_typ = 't';
    SELECT field_id INTO STRICT v_wh_fid FROM a_type_field_map WHERE owner_id = v_bal_id AND field_name = 'warehouse$';
    SELECT source_sql INTO STRICT v_v6_sql FROM a_dynamic_view_map WHERE view_ref = '00000000-0000-0000-0000-000409fdffec';
    SELECT m.function_oid::regprocedure INTO STRICT v_v6_bal_fn
      FROM a_generated_register_function_map m
     WHERE m.view_ref = '00000000-0000-0000-0000-000409fdffec' AND m.function_name = 'balance';
    SELECT format_type(p.proargtypes[3], NULL) INTO STRICT v_v6_disc FROM pg_proc p WHERE p.oid = v_v6_bal_fn::oid;
    SELECT discriminator INTO STRICT v_disc_not_in FROM pg_temp.w2_compiled WHERE tag = 'bt_bal_not_in';
    SELECT discriminator INTO STRICT v_disc_or_list FROM pg_temp.w2_compiled WHERE tag = 'bt_bal_or_list';
    SELECT discriminator INTO STRICT v_disc_or_two_lists FROM pg_temp.w2_compiled WHERE tag = 'bt_bal_or_two_lists';
    SELECT discriminator INTO STRICT v_disc_rrw_ts FROM pg_temp.w2_compiled WHERE tag = 'rrw_bal_ts';
    SELECT discriminator INTO STRICT v_disc_rrw_bnd FROM pg_temp.w2_compiled WHERE tag = 'rrw_bal_boundary';
    SELECT discriminator INTO STRICT v_disc_rrw_pos FROM pg_temp.w2_compiled WHERE tag = 'rrw_bal_pos';
    SELECT id INTO STRICT v_rrw_id FROM a_type_map WHERE type_name = 'rrw_stock' AND t_typ = 't';
    v_rrw_bal_id := '5' || right(v_rrw_id, 4);
    SELECT right(id, 4) INTO STRICT v_doc_suffix FROM a_type_map WHERE type_name = 'rrw_document' AND t_typ = 't';
    SELECT sku$ INTO STRICT v_sku FROM bt_compare_stock WHERE active$ AND period$ < timestamp '2025-03-31 23:59:59' LIMIT 1;

    SET LOCAL track_functions = 'all';

    -- ------------------------------------------------------------------------
    -- 7a. W2R-14: Empty positive list -> 0 rows, 0 use_tail, 0 table scans!
    -- ------------------------------------------------------------------------
    -- 7a-1. Published V6 for Q1 with warehouses = '{}'
    v_empty_bind := jsonb_build_object(
        'begin_period', '2025-01-01 00:00:00',
        'end_period', '2025-03-31 23:59:59',
        'warehouses', '{}'
    );
    SET LOCAL ROLE r1_runtime;
    SELECT coalesce((SELECT calls FROM pg_stat_xact_user_functions WHERE funcid = v_elig_oid), 0),
           coalesce((SELECT calls FROM pg_stat_xact_user_functions WHERE funcid = v_pref_oid), 0),
           coalesce((SELECT seq_scan FROM pg_stat_xact_user_tables WHERE relid = v_stock_oid), 0),
           coalesce((SELECT seq_tup_read FROM pg_stat_xact_user_tables WHERE relid = v_stock_oid), 0),
           coalesce((SELECT idx_scan FROM pg_stat_xact_user_tables WHERE relid = v_stock_oid), 0),
           coalesce((SELECT idx_tup_fetch FROM pg_stat_xact_user_tables WHERE relid = v_stock_oid), 0),
           coalesce((SELECT seq_scan FROM pg_stat_xact_user_tables WHERE relid = v_stock_bal_oid), 0),
           coalesce((SELECT seq_tup_read FROM pg_stat_xact_user_tables WHERE relid = v_stock_bal_oid), 0),
           coalesce((SELECT idx_scan FROM pg_stat_xact_user_tables WHERE relid = v_stock_bal_oid), 0),
           coalesce((SELECT idx_tup_fetch FROM pg_stat_xact_user_tables WHERE relid = v_stock_bal_oid), 0)
      INTO v_e0, v_p0, v_ms0, v_mt0, v_mi0, v_mf0, v_bs0, v_bt0, v_bi0, v_bf0;

    EXECUTE format('SELECT count(*) FROM (%s) q',
        replace(v_v6_sql, '$2', quote_literal(v_empty_bind::text) || '::jsonb')) INTO v_cnt;

    SELECT coalesce((SELECT calls FROM pg_stat_xact_user_functions WHERE funcid = v_elig_oid), 0),
           coalesce((SELECT calls FROM pg_stat_xact_user_functions WHERE funcid = v_pref_oid), 0),
           coalesce((SELECT seq_scan FROM pg_stat_xact_user_tables WHERE relid = v_stock_oid), 0),
           coalesce((SELECT seq_tup_read FROM pg_stat_xact_user_tables WHERE relid = v_stock_oid), 0),
           coalesce((SELECT idx_scan FROM pg_stat_xact_user_tables WHERE relid = v_stock_oid), 0),
           coalesce((SELECT idx_tup_fetch FROM pg_stat_xact_user_tables WHERE relid = v_stock_oid), 0),
           coalesce((SELECT seq_scan FROM pg_stat_xact_user_tables WHERE relid = v_stock_bal_oid), 0),
           coalesce((SELECT seq_tup_read FROM pg_stat_xact_user_tables WHERE relid = v_stock_bal_oid), 0),
           coalesce((SELECT idx_scan FROM pg_stat_xact_user_tables WHERE relid = v_stock_bal_oid), 0),
           coalesce((SELECT idx_tup_fetch FROM pg_stat_xact_user_tables WHERE relid = v_stock_bal_oid), 0)
      INTO v_e1, v_p1, v_ms1, v_mt1, v_mi1, v_mf1, v_bs1, v_bt1, v_bi1, v_bf1;
    ASSERT v_cnt = 0 AND (v_e1 - v_e0) = 0 AND (v_p1 - v_p0) = 0
       AND (v_ms1 - v_ms0) = 0 AND (v_mt1 - v_mt0) = 0 AND (v_mi1 - v_mi0) = 0 AND (v_mf1 - v_mf0) = 0
       AND (v_bs1 - v_bs0) = 0 AND (v_bt1 - v_bt0) = 0 AND (v_bi1 - v_bi0) = 0 AND (v_bf1 - v_bf0) = 0,
        format('W2R-14 V6 empty list leaked work: rows=%s elig=%s pref=%s mov=%s/%s/%s/%s bal=%s/%s/%s/%s',
               v_cnt, v_e1 - v_e0, v_p1 - v_p0, v_ms1 - v_ms0, v_mt1 - v_mt0, v_mi1 - v_mi0, v_mf1 - v_mf0,
               v_bs1 - v_bs0, v_bt1 - v_bt0, v_bi1 - v_bi0, v_bf1 - v_bf0);

    -- 7a-2. Prepared published balance with force_generic_plan + empty array parameter on mid-history date
    SET LOCAL plan_cache_mode = 'force_generic_plan';
    EXECUTE format('PREPARE w2r14_gen_bal(sys_timestamp, "bt_compare_warehouse$_ref"[]) AS SELECT count(*) FROM balance(NULL::bt_compare_stock, $1, $2, TRUE::%s)', v_v6_disc);
    v_e0 := v_e1; v_p0 := v_p1; v_ms0 := v_ms1; v_mt0 := v_mt1; v_mi0 := v_mi1; v_mf0 := v_mf1;
    v_bs0 := v_bs1; v_bt0 := v_bt1; v_bi0 := v_bi1; v_bf0 := v_bf1;
    EXECUTE 'EXECUTE w2r14_gen_bal(timestamp ''2025-03-31 23:59:59''::sys_timestamp, ''{}''::"bt_compare_warehouse$_ref"[])' INTO v_cnt;
    DEALLOCATE w2r14_gen_bal;
    RESET plan_cache_mode;
    SELECT coalesce((SELECT calls FROM pg_stat_xact_user_functions WHERE funcid = v_elig_oid), 0),
           coalesce((SELECT calls FROM pg_stat_xact_user_functions WHERE funcid = v_pref_oid), 0),
           coalesce((SELECT seq_scan FROM pg_stat_xact_user_tables WHERE relid = v_stock_oid), 0),
           coalesce((SELECT seq_tup_read FROM pg_stat_xact_user_tables WHERE relid = v_stock_oid), 0),
           coalesce((SELECT idx_scan FROM pg_stat_xact_user_tables WHERE relid = v_stock_oid), 0),
           coalesce((SELECT idx_tup_fetch FROM pg_stat_xact_user_tables WHERE relid = v_stock_oid), 0),
           coalesce((SELECT seq_scan FROM pg_stat_xact_user_tables WHERE relid = v_stock_bal_oid), 0),
           coalesce((SELECT seq_tup_read FROM pg_stat_xact_user_tables WHERE relid = v_stock_bal_oid), 0),
           coalesce((SELECT idx_scan FROM pg_stat_xact_user_tables WHERE relid = v_stock_bal_oid), 0),
           coalesce((SELECT idx_tup_fetch FROM pg_stat_xact_user_tables WHERE relid = v_stock_bal_oid), 0)
      INTO v_e1, v_p1, v_ms1, v_mt1, v_mi1, v_mf1, v_bs1, v_bt1, v_bi1, v_bf1;
    ASSERT v_cnt = 0 AND (v_e1 - v_e0) = 0 AND (v_p1 - v_p0) = 0
       AND (v_ms1 - v_ms0) = 0 AND (v_mt1 - v_mt0) = 0 AND (v_mi1 - v_mi0) = 0 AND (v_mf1 - v_mf0) = 0
       AND (v_bs1 - v_bs0) = 0 AND (v_bt1 - v_bt0) = 0 AND (v_bi1 - v_bi0) = 0 AND (v_bf1 - v_bf0) = 0,
        format('W2R-14 prepared generic balance empty list leaked work: rows=%s elig=%s pref=%s mov=%s/%s/%s/%s bal=%s/%s/%s/%s',
               v_cnt, v_e1 - v_e0, v_p1 - v_p0, v_ms1 - v_ms0, v_mt1 - v_mt0, v_mi1 - v_mi0, v_mf1 - v_mf0,
               v_bs1 - v_bs0, v_bt1 - v_bt0, v_bi1 - v_bi0, v_bf1 - v_bf0);
    RESET ROLE;

    -- 7a-3. Relational planner with empty positive members on 2025-03-31 (BOTH planning AND execution = 0 scans!)
    v_e0 := v_e1; v_p0 := v_p1; v_ms0 := v_ms1; v_mt0 := v_mt1; v_mi0 := v_mi1; v_mf0 := v_mf1;
    v_bs0 := v_bs1; v_bt0 := v_bt1; v_bi0 := v_bi1; v_bf0 := v_bf1;
    SELECT out_sql, out_bindings INTO STRICT v_rel_sql, v_rel_bind
      FROM a_register_balance_relational_plan(
          v_bal_id, timestamp '2025-03-31 23:59:59', NULL::uuid, false,
          jsonb_build_object(v_wh_fid, jsonb_build_object('members', '[]'::jsonb, 'negated', false)),
          NULL::text
      );
    v_rel_exec := replace(v_rel_sql, '$2', quote_literal(v_rel_bind::text) || '::jsonb');
    SET LOCAL ROLE r1_runtime;
    EXECUTE format('SELECT count(*) FROM (%s) r', v_rel_exec) INTO v_cnt;
    RESET ROLE;
    SELECT coalesce((SELECT calls FROM pg_stat_xact_user_functions WHERE funcid = v_elig_oid), 0),
           coalesce((SELECT calls FROM pg_stat_xact_user_functions WHERE funcid = v_pref_oid), 0),
           coalesce((SELECT seq_scan FROM pg_stat_xact_user_tables WHERE relid = v_stock_oid), 0),
           coalesce((SELECT seq_tup_read FROM pg_stat_xact_user_tables WHERE relid = v_stock_oid), 0),
           coalesce((SELECT idx_scan FROM pg_stat_xact_user_tables WHERE relid = v_stock_oid), 0),
           coalesce((SELECT idx_tup_fetch FROM pg_stat_xact_user_tables WHERE relid = v_stock_oid), 0),
           coalesce((SELECT seq_scan FROM pg_stat_xact_user_tables WHERE relid = v_stock_bal_oid), 0),
           coalesce((SELECT seq_tup_read FROM pg_stat_xact_user_tables WHERE relid = v_stock_bal_oid), 0),
           coalesce((SELECT idx_scan FROM pg_stat_xact_user_tables WHERE relid = v_stock_bal_oid), 0),
           coalesce((SELECT idx_tup_fetch FROM pg_stat_xact_user_tables WHERE relid = v_stock_bal_oid), 0)
      INTO v_e1, v_p1, v_ms1, v_mt1, v_mi1, v_mf1, v_bs1, v_bt1, v_bi1, v_bf1;
    ASSERT v_cnt = 0 AND (v_e1 - v_e0) = 0 AND (v_p1 - v_p0) = 0
       AND (v_ms1 - v_ms0) = 0 AND (v_mt1 - v_mt0) = 0 AND (v_mi1 - v_mi0) = 0 AND (v_mf1 - v_mf0) = 0
       AND (v_bs1 - v_bs0) = 0 AND (v_bt1 - v_bt0) = 0 AND (v_bi1 - v_bi0) = 0 AND (v_bf1 - v_bf0) = 0,
        format('W2R-14 relational empty list leaked work: rows=%s elig=%s pref=%s mov=%s/%s/%s/%s bal=%s/%s/%s/%s',
               v_cnt, v_e1 - v_e0, v_p1 - v_p0, v_ms1 - v_ms0, v_mt1 - v_mt0, v_mi1 - v_mi0, v_mf1 - v_mf0,
               v_bs1 - v_bs0, v_bt1 - v_bt0, v_bi1 - v_bi0, v_bf1 - v_bf0);

    -- 7a-4. Parity for non-empty list, NOT IN ('{}'), NOT IN ('{NTH}'), and OR with independently true branch!
    SELECT out_sql, out_bindings INTO STRICT v_rel_sql, v_rel_bind
      FROM a_register_balance_relational_plan(
          v_bal_id, timestamp '2025-03-31 23:59:59', NULL::uuid, false,
          jsonb_build_object(v_wh_fid, jsonb_build_object('members', '[]'::jsonb, 'negated', true)),
          NULL::text
      );
    v_rel_exec := replace(v_rel_sql, '$2', quote_literal(v_rel_bind::text) || '::jsonb');
    SET LOCAL ROLE r1_runtime;
    -- NOT IN ('{}') must return ALL visible rows (matching raw movements 0/0)!
    EXECUTE format(
        $q$
        WITH rel AS (SELECT (record_value).warehouse$, (record_value).sku$, (record_value).quantity$ FROM (%s) r),
             cmp AS (SELECT warehouse$, sku$, quantity$ FROM balance(NULL::bt_compare_stock, timestamp '2025-03-31 23:59:59'::sys_timestamp, '{}'::"bt_compare_warehouse$_ref"[], TRUE::%I)),
             raw AS (
                 SELECT warehouse$, sku$, sum(CASE WHEN is_debit$ THEN quantity$::numeric ELSE -(quantity$::numeric) END)::app_number_quantity AS quantity$
                   FROM bt_compare_stock WHERE active$ AND period$ < timestamp '2025-03-31 23:59:59'
                  GROUP BY warehouse$, sku$
                 HAVING sum(CASE WHEN is_debit$ THEN quantity$::numeric ELSE -(quantity$::numeric) END) <> 0
             )
        SELECT (SELECT count(*) FROM (TABLE rel EXCEPT ALL TABLE raw) a)
             + (SELECT count(*) FROM (TABLE raw EXCEPT ALL TABLE rel) b)
             + (SELECT count(*) FROM (TABLE cmp EXCEPT ALL TABLE raw) c)
             + (SELECT count(*) FROM (TABLE raw EXCEPT ALL TABLE cmp) d)
        $q$,
        v_rel_exec, v_disc_not_in
    ) INTO v_diff;
    ASSERT v_diff = 0, format('W2R-14 NOT IN empty list parity mismatch: diff=%s', v_diff);

    -- NOT IN ('{NTH}') parity
    EXECUTE format(
        $q$
        WITH cmp AS (SELECT warehouse$, sku$, quantity$ FROM balance(NULL::bt_compare_stock, timestamp '2025-03-31 23:59:59'::sys_timestamp, ARRAY[%L]::"bt_compare_warehouse$_ref"[], TRUE::%I)),
             raw AS (
                 SELECT warehouse$, sku$, sum(CASE WHEN is_debit$ THEN quantity$::numeric ELSE -(quantity$::numeric) END)::app_number_quantity AS quantity$
                   FROM bt_compare_stock WHERE active$ AND period$ < timestamp '2025-03-31 23:59:59' AND warehouse$ <> %L
                  GROUP BY warehouse$, sku$
                 HAVING sum(CASE WHEN is_debit$ THEN quantity$::numeric ELSE -(quantity$::numeric) END) <> 0
             )
        SELECT (SELECT count(*) FROM (TABLE cmp EXCEPT ALL TABLE raw) a)
             + (SELECT count(*) FROM (TABLE raw EXCEPT ALL TABLE cmp) b)
        $q$,
        v_nth, v_disc_not_in, v_nth
    ) INTO v_diff;
    ASSERT v_diff = 0, format('W2R-14 NOT IN non-empty list parity mismatch: diff=%s', v_diff);

    -- OR with empty IN branch + independently true sku$ = v_sku branch must NOT short-circuit!
    EXECUTE format(
        $q$
        WITH cmp AS (SELECT warehouse$, sku$, quantity$ FROM balance(NULL::bt_compare_stock, timestamp '2025-03-31 23:59:59'::sys_timestamp, '{}'::"bt_compare_warehouse$_ref"[], %L::"bt_compare_sku$_ref", TRUE::%I)),
             raw AS (
                 SELECT warehouse$, sku$, sum(CASE WHEN is_debit$ THEN quantity$::numeric ELSE -(quantity$::numeric) END)::app_number_quantity AS quantity$
                   FROM bt_compare_stock WHERE active$ AND period$ < timestamp '2025-03-31 23:59:59' AND sku$ = %L
                  GROUP BY warehouse$, sku$
                 HAVING sum(CASE WHEN is_debit$ THEN quantity$::numeric ELSE -(quantity$::numeric) END) <> 0
             )
        SELECT (SELECT count(*) FROM cmp),
               (SELECT count(*) FROM (TABLE cmp EXCEPT ALL TABLE raw) a)
             + (SELECT count(*) FROM (TABLE raw EXCEPT ALL TABLE cmp) b)
        $q$,
        v_sku, v_disc_or_list, v_sku
    ) INTO v_cnt, v_diff;
    ASSERT v_cnt > 0 AND v_diff = 0, format('W2R-14 OR with empty IN branch failed: cnt=%s diff=%s', v_cnt, v_diff);
    RESET ROLE;
    RAISE NOTICE 'W2R-14 empty-list short-circuit checks: ALL PASS (V6/generic/relational = 0 scans & 0 use_tail; NOT IN & OR = 0/0 parity, OR rows=%)', v_cnt;

    -- 7a-5. W2R-18 / W2R-21: OR of two positive IN lists executed across all 4 combinations
    --       through ONE prepared generic statement (verified via pg_prepared_statements: 4 / 0).
    SET LOCAL ROLE r1_runtime;
    SET LOCAL plan_cache_mode = 'force_generic_plan';
    EXECUTE format(
        'PREPARE w2r18_or_two(sys_timestamp, "bt_compare_warehouse$_ref"[], "bt_compare_warehouse$_ref"[]) AS ' ||
        'SELECT warehouse$, sku$, quantity$ FROM balance(NULL::bt_compare_stock, $1, $2, $3, TRUE::%I)',
        v_disc_or_two_lists
    );
    -- Measure ({}, {}) in complete isolation before any reference queries run.
    SELECT coalesce((SELECT calls FROM pg_stat_xact_user_functions WHERE funcid = v_elig_oid), 0),
           coalesce((SELECT calls FROM pg_stat_xact_user_functions WHERE funcid = v_pref_oid), 0),
           coalesce((SELECT seq_scan FROM pg_stat_xact_user_tables WHERE relid = v_stock_oid), 0),
           coalesce((SELECT seq_tup_read FROM pg_stat_xact_user_tables WHERE relid = v_stock_oid), 0),
           coalesce((SELECT idx_scan FROM pg_stat_xact_user_tables WHERE relid = v_stock_oid), 0),
           coalesce((SELECT idx_tup_fetch FROM pg_stat_xact_user_tables WHERE relid = v_stock_oid), 0),
           coalesce((SELECT seq_scan FROM pg_stat_xact_user_tables WHERE relid = v_stock_bal_oid), 0),
           coalesce((SELECT seq_tup_read FROM pg_stat_xact_user_tables WHERE relid = v_stock_bal_oid), 0),
           coalesce((SELECT idx_scan FROM pg_stat_xact_user_tables WHERE relid = v_stock_bal_oid), 0),
           coalesce((SELECT idx_tup_fetch FROM pg_stat_xact_user_tables WHERE relid = v_stock_bal_oid), 0)
      INTO v_e0, v_p0, v_ms0, v_mt0, v_mi0, v_mf0, v_bs0, v_bt0, v_bi0, v_bf0;
    EXECUTE 'CREATE TEMP TABLE pg_temp.w2r18_c0 ON COMMIT DROP AS EXECUTE w2r18_or_two(timestamp ''2025-03-31 23:59:59''::sys_timestamp, ''{}''::"bt_compare_warehouse$_ref"[], ''{}''::"bt_compare_warehouse$_ref"[])';
    SELECT coalesce((SELECT calls FROM pg_stat_xact_user_functions WHERE funcid = v_elig_oid), 0),
           coalesce((SELECT calls FROM pg_stat_xact_user_functions WHERE funcid = v_pref_oid), 0),
           coalesce((SELECT seq_scan FROM pg_stat_xact_user_tables WHERE relid = v_stock_oid), 0),
           coalesce((SELECT seq_tup_read FROM pg_stat_xact_user_tables WHERE relid = v_stock_oid), 0),
           coalesce((SELECT idx_scan FROM pg_stat_xact_user_tables WHERE relid = v_stock_oid), 0),
           coalesce((SELECT idx_tup_fetch FROM pg_stat_xact_user_tables WHERE relid = v_stock_oid), 0),
           coalesce((SELECT seq_scan FROM pg_stat_xact_user_tables WHERE relid = v_stock_bal_oid), 0),
           coalesce((SELECT seq_tup_read FROM pg_stat_xact_user_tables WHERE relid = v_stock_bal_oid), 0),
           coalesce((SELECT idx_scan FROM pg_stat_xact_user_tables WHERE relid = v_stock_bal_oid), 0),
           coalesce((SELECT idx_tup_fetch FROM pg_stat_xact_user_tables WHERE relid = v_stock_bal_oid), 0)
      INTO v_e1, v_p1, v_ms1, v_mt1, v_mi1, v_mf1, v_bs1, v_bt1, v_bi1, v_bf1;
    SELECT count(*) INTO v_cnt0 FROM pg_temp.w2r18_c0;
    ASSERT v_cnt0 = 0 AND (v_e1 - v_e0) = 0 AND (v_p1 - v_p0) = 0
       AND (v_ms1 - v_ms0) = 0 AND (v_mt1 - v_mt0) = 0 AND (v_mi1 - v_mi0) = 0 AND (v_mf1 - v_mf0) = 0
       AND (v_bs1 - v_bs0) = 0 AND (v_bt1 - v_bt0) = 0 AND (v_bi1 - v_bi0) = 0 AND (v_bf1 - v_bf0) = 0,
        format('W2R-18 OR of two empty IN lists leaked work: rows=%s elig=%s pref=%s mov=%s/%s/%s/%s bal=%s/%s/%s/%s',
               v_cnt0, v_e1 - v_e0, v_p1 - v_p0, v_ms1 - v_ms0, v_mt1 - v_mt0, v_mi1 - v_mi0, v_mf1 - v_mf0,
               v_bs1 - v_bs0, v_bt1 - v_bt0, v_bi1 - v_bi0, v_bf1 - v_bf0);

    -- Execute the remaining 3 combinations through the SAME prepared generic statement!
    EXECUTE format('CREATE TEMP TABLE pg_temp.w2r18_c1 ON COMMIT DROP AS EXECUTE w2r18_or_two(timestamp ''2025-03-31 23:59:59''::sys_timestamp, ARRAY[%L]::"bt_compare_warehouse$_ref"[], ''{}''::"bt_compare_warehouse$_ref"[])', v_nth);
    EXECUTE format('CREATE TEMP TABLE pg_temp.w2r18_c2 ON COMMIT DROP AS EXECUTE w2r18_or_two(timestamp ''2025-03-31 23:59:59''::sys_timestamp, ''{}''::"bt_compare_warehouse$_ref"[], ARRAY[%L]::"bt_compare_warehouse$_ref"[])', v_sth);
    EXECUTE format('CREATE TEMP TABLE pg_temp.w2r18_c3 ON COMMIT DROP AS EXECUTE w2r18_or_two(timestamp ''2025-03-31 23:59:59''::sys_timestamp, ARRAY[%L]::"bt_compare_warehouse$_ref"[], ARRAY[%L]::"bt_compare_warehouse$_ref"[])', v_nth, v_sth);

    -- Verify plan reuse counters BEFORE DEALLOCATE.
    SELECT generic_plans, custom_plans INTO STRICT v_gen_plans, v_cust_plans
      FROM pg_prepared_statements WHERE name = 'w2r18_or_two';
    DEALLOCATE w2r18_or_two;
    RESET plan_cache_mode;
    ASSERT v_gen_plans = 4 AND v_cust_plans = 0,
        format('W2R-21 expected generic_plans=4 / custom_plans=0, got %s / %s', v_gen_plans, v_cust_plans);

    -- Compare all 4 results against independent raw movement aggregation in both directions!
    EXECUTE format(
        $q$
        WITH r0 AS (
                 SELECT warehouse$, sku$, sum(CASE WHEN is_debit$ THEN quantity$::numeric ELSE -(quantity$::numeric) END)::app_number_quantity AS quantity$
                   FROM bt_compare_stock WHERE active$ AND period$ < timestamp '2025-03-31 23:59:59' AND false
                  GROUP BY warehouse$, sku$
             ),
             r1 AS (
                 SELECT warehouse$, sku$, sum(CASE WHEN is_debit$ THEN quantity$::numeric ELSE -(quantity$::numeric) END)::app_number_quantity AS quantity$
                   FROM bt_compare_stock WHERE active$ AND period$ < timestamp '2025-03-31 23:59:59' AND warehouse$ = %L
                  GROUP BY warehouse$, sku$
                 HAVING sum(CASE WHEN is_debit$ THEN quantity$::numeric ELSE -(quantity$::numeric) END) <> 0
             ),
             r2 AS (
                 SELECT warehouse$, sku$, sum(CASE WHEN is_debit$ THEN quantity$::numeric ELSE -(quantity$::numeric) END)::app_number_quantity AS quantity$
                   FROM bt_compare_stock WHERE active$ AND period$ < timestamp '2025-03-31 23:59:59' AND warehouse$ = %L
                  GROUP BY warehouse$, sku$
                 HAVING sum(CASE WHEN is_debit$ THEN quantity$::numeric ELSE -(quantity$::numeric) END) <> 0
             ),
             r3 AS (
                 SELECT warehouse$, sku$, sum(CASE WHEN is_debit$ THEN quantity$::numeric ELSE -(quantity$::numeric) END)::app_number_quantity AS quantity$
                   FROM bt_compare_stock WHERE active$ AND period$ < timestamp '2025-03-31 23:59:59' AND warehouse$ IN (%L, %L)
                  GROUP BY warehouse$, sku$
                 HAVING sum(CASE WHEN is_debit$ THEN quantity$::numeric ELSE -(quantity$::numeric) END) <> 0
             )
        SELECT (SELECT count(*) FROM pg_temp.w2r18_c1),
               (SELECT count(*) FROM pg_temp.w2r18_c2),
               (SELECT count(*) FROM pg_temp.w2r18_c3),
               (SELECT count(*) FROM (TABLE pg_temp.w2r18_c0 EXCEPT ALL TABLE r0) a0) + (SELECT count(*) FROM (TABLE r0 EXCEPT ALL TABLE pg_temp.w2r18_c0) b0)
             + (SELECT count(*) FROM (TABLE pg_temp.w2r18_c1 EXCEPT ALL TABLE r1) a1) + (SELECT count(*) FROM (TABLE r1 EXCEPT ALL TABLE pg_temp.w2r18_c1) b1)
             + (SELECT count(*) FROM (TABLE pg_temp.w2r18_c2 EXCEPT ALL TABLE r2) a2) + (SELECT count(*) FROM (TABLE r2 EXCEPT ALL TABLE pg_temp.w2r18_c2) b2)
             + (SELECT count(*) FROM (TABLE pg_temp.w2r18_c3 EXCEPT ALL TABLE r3) a3) + (SELECT count(*) FROM (TABLE r3 EXCEPT ALL TABLE pg_temp.w2r18_c3) b3)
        $q$,
        v_nth, v_sth, v_nth, v_sth
    ) INTO v_cnt1, v_cnt2, v_cnt, v_diff;
    DROP TABLE pg_temp.w2r18_c0, pg_temp.w2r18_c1, pg_temp.w2r18_c2, pg_temp.w2r18_c3;
    RESET ROLE;
    ASSERT v_cnt1 > 0 AND v_cnt2 > 0 AND v_cnt = v_cnt1 + v_cnt2 AND v_diff = 0,
        format('W2R-18/W2R-21 prepared generic OR-list parity failed: counts=%s/%s/%s/%s diff=%s',
               v_cnt0, v_cnt1, v_cnt2, v_cnt, v_diff);
    RAISE NOTICE 'W2R-18/W2R-21 OR of two IN lists (1 prepared plan, generic=%/custom=%): rows=%/%/%/%, ({},{})=0 elig / 0 pref / 0 scans, all 4 combos EXCEPT ALL=0/0',
        v_gen_plans, v_cust_plans, v_cnt0, v_cnt1, v_cnt2, v_cnt;

    -- ------------------------------------------------------------------------
    -- 7b. W2R-15: Period selection must not probe movements, even with
    --     4,000 or 40,000 inactive June rows.
    -- ------------------------------------------------------------------------
    SET LOCAL ROLE r1_runtime;
    SELECT coalesce((SELECT seq_scan FROM pg_stat_xact_user_tables WHERE relid = v_stock_oid), 0),
           coalesce((SELECT seq_tup_read FROM pg_stat_xact_user_tables WHERE relid = v_stock_oid), 0),
           coalesce((SELECT idx_scan FROM pg_stat_xact_user_tables WHERE relid = v_stock_oid), 0),
           coalesce((SELECT idx_tup_fetch FROM pg_stat_xact_user_tables WHERE relid = v_stock_oid), 0)
      INTO v_ms0, v_mt0, v_mi0, v_mf0;
    v_pref := (a_register_balance_period(v_stock_oid, v_stock_bal_oid, timestamp '2025-03-31 23:59:59', NULL, false)).use_tail;
    SELECT coalesce((SELECT seq_scan FROM pg_stat_xact_user_tables WHERE relid = v_stock_oid), 0),
           coalesce((SELECT seq_tup_read FROM pg_stat_xact_user_tables WHERE relid = v_stock_oid), 0),
           coalesce((SELECT idx_scan FROM pg_stat_xact_user_tables WHERE relid = v_stock_oid), 0),
           coalesce((SELECT idx_tup_fetch FROM pg_stat_xact_user_tables WHERE relid = v_stock_oid), 0)
      INTO v_ms1, v_mt1, v_mi1, v_mf1;
    ASSERT v_pref IS TRUE AND (v_ms1 - v_ms0) = 0 AND (v_mt1 - v_mt0) = 0 AND (v_mf1 - v_mf0) = 0,
        format('W2R-15 dev_p1 2025-03-31 use_tail regressed: pref=%s seq=%s/%s idx=%s/%s',
               v_pref, v_ms1 - v_ms0, v_mt1 - v_mt0, v_mi1 - v_mi0, v_mf1 - v_mf0);
    RAISE NOTICE 'W2R-15 dev_p1 2025-03-31 use_tail: result=%, seq_scan=%/% rows, idx_scan=%/% fetches',
        v_pref, v_ms1 - v_ms0, v_mt1 - v_mt0, v_mi1 - v_mi0, v_mf1 - v_mf0;
    RESET ROLE;

    CALL a_set_register_balance_totals(v_rrw_id,NULL,NULL,false);
    -- Synthetic fixture on rrw_stock: 1 active Jan row + N inactive June rows (N = 4,000 and 40,000)
    DECLARE
        v_pref_buf_4k numeric := 0;
        v_cmp_buf_4k numeric := 0;
    BEGIN
    FOREACH v_size IN ARRAY ARRAY[4000, 40000] LOOP
        TRUNCATE rrw_stock, "rrw_stock$balance";
        INSERT INTO rrw_stock(period$, recorder$, rn$, active$, is_debit$, warehouse$, quantity$) VALUES
            ('2025-01-15 10:00:00', ('00000000-0000-4000-8000-00000001' || v_doc_suffix)::"rrw_document$_ref", 1, true, true, 'W15', 1);
        INSERT INTO rrw_stock(period$, recorder$, rn$, active$, is_debit$, warehouse$, quantity$)
        SELECT timestamp '2025-06-15 10:00:00',
               ('00000000-0000-4000-8000-' || lpad((g + 1)::text, 8, '0') || v_doc_suffix)::"rrw_document$_ref",
               1, false, true, 'W15', 5
          FROM generate_series(1, v_size) AS g;
        CALL a_call_rebuild_register_auxiliary(v_rrw_id);
        ANALYZE rrw_stock;
        ANALYZE "rrw_stock$balance";

        SELECT out_sql, out_bindings INTO STRICT v_rel_sql, v_rel_bind
          FROM a_register_balance_relational_plan(v_rrw_bal_id, timestamp '2025-02-01 00:00:00', NULL::uuid, false, '{}'::jsonb, NULL::text);
        v_rel_exec := replace(v_rel_sql, '$2', quote_literal(v_rel_bind::text) || '::jsonb');

        SET LOCAL ROLE r1_runtime;
        -- Warm relcache after ANALYZE so buffer measurements reflect steady-state execution.
        v_pref := (a_register_balance_period(v_rrw_oid, v_rrw_bal_oid, timestamp '2025-02-01 00:00:00', NULL, false)).use_tail;
        ASSERT v_pref IS FALSE, format('W2R-15 N=%s expected use_tail=false, got %s', v_size, v_pref);

        SELECT coalesce((SELECT seq_scan FROM pg_stat_xact_user_tables WHERE relid = v_rrw_oid), 0),
               coalesce((SELECT idx_tup_fetch FROM pg_stat_xact_user_tables WHERE relid = v_rrw_oid), 0)
          INTO v_ms0, v_mf0;
        EXECUTE 'EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) SELECT a_register_balance_period($1, $2, timestamp ''2025-02-01 00:00:00'', NULL, false)'
          INTO v_plan USING v_rrw_oid, v_rrw_bal_oid;
        v_pref_buf := coalesce((v_plan #>> '{0,Plan,Shared Hit Blocks}')::numeric, 0) + coalesce((v_plan #>> '{0,Plan,Shared Read Blocks}')::numeric, 0);
        SELECT coalesce((SELECT seq_scan FROM pg_stat_xact_user_tables WHERE relid = v_rrw_oid), 0),
               coalesce((SELECT idx_tup_fetch FROM pg_stat_xact_user_tables WHERE relid = v_rrw_oid), 0)
          INTO v_ms1, v_mf1;
        ASSERT (v_ms1 - v_ms0) = 0 AND (v_mf1 - v_mf0) = 0 AND v_pref_buf <= 200,
            format('W2R-15 N=%s use_tail scanned too much: seq=%s fetch=%s buf=%s',
                   v_size, v_ms1 - v_ms0, v_mf1 - v_mf0, v_pref_buf);

        -- Warm compiled balance once after ANALYZE so catalog/relcache buffers are steady-state.
        EXECUTE format('SELECT count(*) FROM balance(NULL::rrw_stock, timestamp ''2025-02-01 00:00:00''::sys_timestamp, TRUE::%I)', v_disc_rrw_ts) INTO v_cnt;
        EXECUTE format('EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) SELECT * FROM balance(NULL::rrw_stock, timestamp ''2025-02-01 00:00:00''::sys_timestamp, TRUE::%I)', v_disc_rrw_ts) INTO v_plan;
        v_cmp_buf := coalesce((v_plan #>> '{0,Plan,Shared Hit Blocks}')::numeric, 0) + coalesce((v_plan #>> '{0,Plan,Shared Read Blocks}')::numeric, 0);
        SELECT coalesce(sum((n->>'Actual Loops')::numeric), 0) INTO v_bal_loops
          FROM jsonb_path_query(v_plan, 'strict $.** ? (@."Relation Name" == "rrw_stock$balance" && @."Actual Loops" > 0)') nodes(n);
        SELECT coalesce(sum((n->>'Actual Rows')::numeric), -1) INTO v_mov_rows
          FROM jsonb_path_query(v_plan, 'strict $.** ? (@."Index Name" == "ri_09ec_period_rec" && @."Actual Loops" > 0)') nodes(n);
        ASSERT v_bal_loops = 0 AND v_mov_rows = 1 AND v_cmp_buf <= 350,
            format('W2R-15 N=%s compiled Balance regressed (bal_loops=%s mov_rows=%s buf=%s)', v_size, v_bal_loops, v_mov_rows, v_cmp_buf);

        EXECUTE 'EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ' || v_rel_exec INTO v_plan;
        v_rel_buf := coalesce((v_plan #>> '{0,Plan,Shared Hit Blocks}')::numeric, 0) + coalesce((v_plan #>> '{0,Plan,Shared Read Blocks}')::numeric, 0);
        SELECT coalesce(sum((n->>'Actual Loops')::numeric), 0) INTO v_bal_loops
          FROM jsonb_path_query(v_plan, 'strict $.** ? (@."Relation Name" == "rrw_stock$balance" && @."Actual Loops" > 0)') nodes(n);
        SELECT coalesce(sum((n->>'Actual Rows')::numeric), -1) INTO v_rel_mov_rows
          FROM jsonb_path_query(v_plan, 'strict $.** ? (@."Index Name" == "ri_09ec_period_rec" && @."Actual Loops" > 0)') nodes(n);
        -- The selector now runs in the reading statement. Preserve the 15-buffer data budget.
        ASSERT v_bal_loops = 0 AND v_rel_mov_rows = 1 AND v_rel_buf - pg_temp.balance_selector_buffers(v_plan) <= 15,
            format('W2R-15 N=%s relational Balance regressed (bal_loops=%s mov_rows=%s buf=%s)', v_size, v_bal_loops, v_rel_mov_rows, v_rel_buf);

        IF v_size = 4000 THEN
            v_pref_buf_4k := v_pref_buf;
            v_cmp_buf_4k := v_cmp_buf;
        ELSE
            ASSERT abs(v_pref_buf - v_pref_buf_4k) <= 10 AND abs(v_cmp_buf - v_cmp_buf_4k) <= 15,
                format('W2R-15 buffers grew with inactive size: pref %s->%s, cmp %s->%s', v_pref_buf_4k, v_pref_buf, v_cmp_buf_4k, v_cmp_buf);
        END IF;

        EXECUTE format(
            $q$
            WITH rel AS (SELECT (record_value).warehouse$, (record_value).quantity$ FROM (%s) r),
                 cmp AS (SELECT warehouse$, quantity$ FROM balance(NULL::rrw_stock, timestamp '2025-02-01 00:00:00'::sys_timestamp, TRUE::%I)),
                 raw AS (
                     SELECT warehouse$, sum(CASE WHEN is_debit$ THEN quantity$::numeric ELSE -(quantity$::numeric) END)::sys_integer AS quantity$
                       FROM rrw_stock WHERE active$ AND period$ < timestamp '2025-02-01 00:00:00'
                      GROUP BY warehouse$
                     HAVING sum(CASE WHEN is_debit$ THEN quantity$::numeric ELSE -(quantity$::numeric) END) <> 0
                 )
            SELECT (SELECT count(*) FROM (TABLE rel EXCEPT ALL TABLE raw) a)
                 + (SELECT count(*) FROM (TABLE raw EXCEPT ALL TABLE rel) b)
                 + (SELECT count(*) FROM (TABLE cmp EXCEPT ALL TABLE raw) c)
                 + (SELECT count(*) FROM (TABLE raw EXCEPT ALL TABLE cmp) d)
            $q$,
            v_rel_exec, v_disc_rrw_ts
        ) INTO v_diff;
        ASSERT v_diff = 0, format('W2R-15 N=%s EXCEPT ALL mismatch: %s', v_size, v_diff);
        RAISE NOTICE 'W2R-15 inactive=%: use_tail(buf=%, fetches=%), compiled(mov_rows=%, buf=%), relational(mov_rows=%, buf=%), EXCEPT ALL=0/0',
            v_size, v_pref_buf, (v_mf1 - v_mf0), v_mov_rows, v_cmp_buf, v_rel_mov_rows, v_rel_buf;
        RESET ROLE;
    END LOOP;
    END;

    CALL a_set_register_balance_totals(v_rrw_id,NULL);
    -- ------------------------------------------------------------------------
    -- 7c. W2R-16: Skewed single-timestamp recorder distribution
    --     (1) Short prefix: doc1=300, doc2=30,000 (UUID near doc3), doc3=3
    --     (2) Short tail:   doc1=30,000, doc2=3 (UUID near doc1), doc3=300
    -- ------------------------------------------------------------------------
    v_d1 := ('00000000-0000-4000-8000-00000001' || v_doc_suffix)::uuid;
    v_d2 := ('ffffffff-ffff-4fff-bfff-fffffffe' || v_doc_suffix)::uuid;
    v_d3 := ('ffffffff-ffff-4fff-bfff-ffffffff' || v_doc_suffix)::uuid;
    TRUNCATE rrw_stock, "rrw_stock$balance";
    INSERT INTO rrw_stock(period$, recorder$, rn$, active$, is_debit$, warehouse$, quantity$)
    SELECT timestamp '2025-05-01 10:00:00', v_d1::"rrw_document$_ref", g, true, true, 'SKEW-P', 1 FROM generate_series(1, 300) g
    UNION ALL
    SELECT timestamp '2025-05-01 10:00:00', v_d2::"rrw_document$_ref", g, true, true, 'SKEW-P', 1 FROM generate_series(1, 30000) g
    UNION ALL
    SELECT timestamp '2025-05-01 10:00:00', v_d3::"rrw_document$_ref", g, true, true, 'SKEW-P', 1 FROM generate_series(1, 3) g;
    CALL a_call_rebuild_register_auxiliary(v_rrw_id);
    ANALYZE rrw_stock;
    ANALYZE "rrw_stock$balance";
    ASSERT (SELECT quantity$ FROM "rrw_stock$balance" WHERE warehouse$ = 'SKEW-P') = 30303;

    CALL a_set_register_balance_totals(v_rrw_id,NULL,NULL,false);
    -- 7c-1. Boundary(doc2, Excluding): MUST choose forward (~300 rows, strict <, 0 filtered, bal_loops=0)!
    SELECT out_sql, out_bindings INTO STRICT v_rel_sql, v_rel_bind
      FROM a_register_balance_relational_plan(v_rrw_bal_id, timestamp '2025-05-01 10:00:00', v_d2, false, '{}'::jsonb, NULL::text);
    v_rel_exec := replace(v_rel_sql, '$2', quote_literal(v_rel_bind::text) || '::jsonb');
    SET LOCAL ROLE r1_runtime;
    EXECUTE format('EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) SELECT * FROM balance(NULL::rrw_stock, ROW(''2025-05-01 10:00:00''::timestamp, %L::uuid, false)::sys_register_boundary, TRUE::%I)', v_d2, v_disc_rrw_bnd) INTO v_plan;
    v_cmp_buf := coalesce((v_plan #>> '{0,Plan,Shared Hit Blocks}')::numeric, 0) + coalesce((v_plan #>> '{0,Plan,Shared Read Blocks}')::numeric, 0);
    SELECT coalesce(sum((n->>'Actual Loops')::numeric), 0) INTO v_bal_loops
      FROM jsonb_path_query(v_plan, 'strict $.** ? (@."Relation Name" == "rrw_stock$balance" && @."Actual Loops" > 0)') nodes(n);
    SELECT string_agg(n->>'Index Cond', ' | '), coalesce(sum((n->>'Actual Rows')::numeric), -1)
      INTO v_idx_cond, v_mov_rows
      FROM jsonb_path_query(v_plan, 'strict $.** ? (@."Index Name" == "ri_09ec_period_rec" && @."Actual Loops" > 0)') nodes(n);
    SELECT coalesce(sum((n->>'Rows Removed by Filter')::numeric), 0) INTO v_rem_filter
      FROM jsonb_path_query(v_plan, 'strict $.** ? (@."Relation Name" == "rrw_stock" && @."Actual Loops" > 0)') nodes(n);
    ASSERT v_bal_loops = 0 AND v_mov_rows = 300 AND v_rem_filter = 0 AND v_idx_cond LIKE '%< ROW(%',
        format('W2R-16 compiled Excluding failed (bal_loops=%s rows=%s rem=%s cond=%s)', v_bal_loops, v_mov_rows, v_rem_filter, v_idx_cond);

    EXECUTE 'EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ' || v_rel_exec INTO v_plan;
    v_rel_buf := coalesce((v_plan #>> '{0,Plan,Shared Hit Blocks}')::numeric, 0) + coalesce((v_plan #>> '{0,Plan,Shared Read Blocks}')::numeric, 0);
    SELECT coalesce(sum((n->>'Actual Loops')::numeric), 0) INTO v_bal_loops
      FROM jsonb_path_query(v_plan, 'strict $.** ? (@."Relation Name" == "rrw_stock$balance" && @."Actual Loops" > 0)') nodes(n);
    SELECT string_agg(n->>'Index Cond', ' | '), coalesce(sum((n->>'Actual Rows')::numeric), -1)
      INTO v_rel_idx_cond, v_rel_mov_rows
      FROM jsonb_path_query(v_plan, 'strict $.** ? (@."Index Name" == "ri_09ec_period_rec" && @."Actual Loops" > 0)') nodes(n);
    SELECT coalesce(sum((n->>'Rows Removed by Filter')::numeric), 0) INTO v_rel_rem_filter
      FROM jsonb_path_query(v_plan, 'strict $.** ? (@."Relation Name" == "rrw_stock" && @."Actual Loops" > 0)') nodes(n);
    ASSERT v_bal_loops = 0 AND v_rel_mov_rows = 300 AND v_rel_rem_filter = 0 AND v_rel_idx_cond LIKE '%< ROW(%',
        format('W2R-16 relational Excluding failed (bal_loops=%s rows=%s rem=%s cond=%s)', v_bal_loops, v_rel_mov_rows, v_rel_rem_filter, v_rel_idx_cond);

    EXECUTE format(
        $q$
        WITH rel AS (SELECT (record_value).warehouse$, (record_value).quantity$ FROM (%s) r),
             cmp AS (SELECT warehouse$, quantity$ FROM balance(NULL::rrw_stock, ROW('2025-05-01 10:00:00'::timestamp, %L::uuid, false)::sys_register_boundary, TRUE::%I)),
             pos AS (SELECT warehouse$, quantity$ FROM balance(NULL::rrw_stock, ROW('2025-05-01 10:00:00'::timestamp, %L::uuid)::sys_register_document_position, TRUE::%I)),
             raw AS (
                 SELECT warehouse$, sum(CASE WHEN is_debit$ THEN quantity$::numeric ELSE -(quantity$::numeric) END)::sys_integer AS quantity$
                   FROM rrw_stock WHERE active$ AND (period$, recorder$) < (timestamp '2025-05-01 10:00:00', %L::"rrw_document$_ref")
                  GROUP BY warehouse$
                 HAVING sum(CASE WHEN is_debit$ THEN quantity$::numeric ELSE -(quantity$::numeric) END) <> 0
             )
        SELECT (SELECT count(*) FROM (TABLE rel EXCEPT ALL TABLE raw) a)
             + (SELECT count(*) FROM (TABLE raw EXCEPT ALL TABLE rel) b)
             + (SELECT count(*) FROM (TABLE cmp EXCEPT ALL TABLE raw) c)
             + (SELECT count(*) FROM (TABLE raw EXCEPT ALL TABLE cmp) d)
             + (SELECT count(*) FROM (TABLE pos EXCEPT ALL TABLE raw) e)
             + (SELECT count(*) FROM (TABLE raw EXCEPT ALL TABLE pos) f)
        $q$,
        v_rel_exec, v_d2, v_disc_rrw_bnd, v_d2, v_disc_rrw_pos, v_d2
    ) INTO v_diff;
    ASSERT v_diff = 0, format('W2R-16 Excluding EXCEPT ALL mismatch: %s', v_diff);
    RAISE NOTICE 'W2R-16 short-prefix (300/30000/3) Excl: compiled(rows=%, rem=%, buf=%), relational(rows=%, rem=%, buf=%), EXCEPT ALL=0/0',
        v_mov_rows, v_rem_filter, v_cmp_buf, v_rel_mov_rows, v_rel_rem_filter, v_rel_buf;
    RESET ROLE;
    CALL a_set_register_balance_totals(v_rrw_id,NULL);

    -- 7c-2. Same doc2 with Including: MUST choose tail (1 totals row + 3 tail rows, strict >, 0 filtered)!
    SELECT out_sql, out_bindings INTO STRICT v_rel_sql, v_rel_bind
      FROM a_register_balance_relational_plan(v_rrw_bal_id, timestamp '2025-05-01 10:00:00', v_d2, true, '{}'::jsonb, NULL::text);
    v_rel_exec := replace(v_rel_sql, '$2', quote_literal(v_rel_bind::text) || '::jsonb');
    SET LOCAL ROLE r1_runtime;
    EXECUTE format('EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) SELECT * FROM balance(NULL::rrw_stock, ROW(''2025-05-01 10:00:00''::timestamp, %L::uuid, true)::sys_register_boundary, TRUE::%I)', v_d2, v_disc_rrw_bnd) INTO v_plan;
    v_cmp_buf := coalesce((v_plan #>> '{0,Plan,Shared Hit Blocks}')::numeric, 0) + coalesce((v_plan #>> '{0,Plan,Shared Read Blocks}')::numeric, 0);
    SELECT coalesce(sum((n->>'Actual Loops')::numeric), 0), coalesce(sum((n->>'Actual Rows')::numeric), 0) INTO v_bal_loops, v_bal_rows
      FROM jsonb_path_query(v_plan, 'strict $.** ? (@."Relation Name" == "rrw_stock$balance" && @."Actual Loops" > 0)') nodes(n);
    SELECT string_agg(n->>'Index Cond', ' | '), coalesce(sum((n->>'Actual Rows')::numeric), -1)
      INTO v_idx_cond, v_mov_rows
      FROM jsonb_path_query(v_plan, 'strict $.** ? (@."Index Name" == "ri_09ec_period_rec" && @."Actual Loops" > 0)') nodes(n);
    SELECT coalesce(sum((n->>'Rows Removed by Filter')::numeric), 0) INTO v_rem_filter
      FROM jsonb_path_query(v_plan, 'strict $.** ? (@."Relation Name" == "rrw_stock" && @."Actual Loops" > 0)') nodes(n);
    ASSERT v_bal_loops = 1 AND v_bal_rows = 1 AND v_mov_rows = 3 AND v_rem_filter = 0 AND v_idx_cond LIKE '%> ROW(%',
        format('W2R-16 compiled Including failed (bal=%s/%s rows=%s rem=%s cond=%s)', v_bal_rows, v_bal_loops, v_mov_rows, v_rem_filter, v_idx_cond);

    EXECUTE 'EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ' || v_rel_exec INTO v_plan;
    v_rel_buf := coalesce((v_plan #>> '{0,Plan,Shared Hit Blocks}')::numeric, 0) + coalesce((v_plan #>> '{0,Plan,Shared Read Blocks}')::numeric, 0);
    SELECT coalesce(sum((n->>'Actual Loops')::numeric), 0), coalesce(sum((n->>'Actual Rows')::numeric), 0) INTO v_bal_loops, v_bal_rows
      FROM jsonb_path_query(v_plan, 'strict $.** ? (@."Relation Name" == "rrw_stock$balance" && @."Actual Loops" > 0)') nodes(n);
    SELECT string_agg(n->>'Index Cond', ' | '), coalesce(sum((n->>'Actual Rows')::numeric), -1)
      INTO v_rel_idx_cond, v_rel_mov_rows
      FROM jsonb_path_query(v_plan, 'strict $.** ? (@."Index Name" == "ri_09ec_period_rec" && @."Actual Loops" > 0)') nodes(n);
    SELECT coalesce(sum((n->>'Rows Removed by Filter')::numeric), 0) INTO v_rel_rem_filter
      FROM jsonb_path_query(v_plan, 'strict $.** ? (@."Relation Name" == "rrw_stock" && @."Actual Loops" > 0)') nodes(n);
    ASSERT v_bal_loops = 1 AND v_bal_rows = 1 AND v_rel_mov_rows = 3 AND v_rel_rem_filter = 0 AND v_rel_idx_cond LIKE '%> ROW(%',
        format('W2R-16 relational Including failed (bal=%s/%s rows=%s rem=%s cond=%s)', v_bal_rows, v_bal_loops, v_rel_mov_rows, v_rel_rem_filter, v_rel_idx_cond);

    EXECUTE format(
        $q$
        WITH rel AS (SELECT (record_value).warehouse$, (record_value).quantity$ FROM (%s) r),
             cmp AS (SELECT warehouse$, quantity$ FROM balance(NULL::rrw_stock, ROW('2025-05-01 10:00:00'::timestamp, %L::uuid, true)::sys_register_boundary, TRUE::%I)),
             raw AS (
                 SELECT warehouse$, sum(CASE WHEN is_debit$ THEN quantity$::numeric ELSE -(quantity$::numeric) END)::sys_integer AS quantity$
                   FROM rrw_stock WHERE active$ AND (period$, recorder$) <= (timestamp '2025-05-01 10:00:00', %L::"rrw_document$_ref")
                  GROUP BY warehouse$
                 HAVING sum(CASE WHEN is_debit$ THEN quantity$::numeric ELSE -(quantity$::numeric) END) <> 0
             )
        SELECT (SELECT count(*) FROM (TABLE rel EXCEPT ALL TABLE raw) a)
             + (SELECT count(*) FROM (TABLE raw EXCEPT ALL TABLE rel) b)
             + (SELECT count(*) FROM (TABLE cmp EXCEPT ALL TABLE raw) c)
             + (SELECT count(*) FROM (TABLE raw EXCEPT ALL TABLE cmp) d)
        $q$,
        v_rel_exec, v_d2, v_disc_rrw_bnd, v_d2
    ) INTO v_diff;
    ASSERT v_diff = 0, format('W2R-16 Including EXCEPT ALL mismatch: %s', v_diff);
    RAISE NOTICE 'W2R-16 short-prefix (300/30000/3) Incl: compiled(bal=%, rows=%, rem=%, buf=%), relational(bal=%, rows=%, rem=%, buf=%), EXCEPT ALL=0/0',
        v_bal_rows, v_mov_rows, v_rem_filter, v_cmp_buf, v_bal_rows, v_rel_mov_rows, v_rel_rem_filter, v_rel_buf;
    RESET ROLE;

    -- 7c-3. Symmetric short-tail fixture: doc1=30,000, doc2=3 (UUID near doc1!), doc3=300; Boundary(doc2, Including) -> tail 300 rows + 1 totals!
    v_d1 := ('00000000-0000-4000-8000-00000001' || v_doc_suffix)::uuid;
    v_d2 := ('00000000-0000-4000-8000-00000002' || v_doc_suffix)::uuid;
    v_d3 := ('ffffffff-ffff-4fff-bfff-ffffffff' || v_doc_suffix)::uuid;
    TRUNCATE rrw_stock, "rrw_stock$balance";
    INSERT INTO rrw_stock(period$, recorder$, rn$, active$, is_debit$, warehouse$, quantity$)
    SELECT timestamp '2025-05-01 10:00:00', v_d1::"rrw_document$_ref", g, true, true, 'SKEW-T', 1 FROM generate_series(1, 30000) g
    UNION ALL
    SELECT timestamp '2025-05-01 10:00:00', v_d2::"rrw_document$_ref", g, true, true, 'SKEW-T', 1 FROM generate_series(1, 3) g
    UNION ALL
    SELECT timestamp '2025-05-01 10:00:00', v_d3::"rrw_document$_ref", g, true, true, 'SKEW-T', 1 FROM generate_series(1, 300) g;
    CALL a_call_rebuild_register_auxiliary(v_rrw_id);
    ANALYZE rrw_stock;
    ANALYZE "rrw_stock$balance";

    SELECT out_sql, out_bindings INTO STRICT v_rel_sql, v_rel_bind
      FROM a_register_balance_relational_plan(v_rrw_bal_id, timestamp '2025-05-01 10:00:00', v_d2, true, '{}'::jsonb, NULL::text);
    v_rel_exec := replace(v_rel_sql, '$2', quote_literal(v_rel_bind::text) || '::jsonb');
    SET LOCAL ROLE r1_runtime;
    EXECUTE format('EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) SELECT * FROM balance(NULL::rrw_stock, ROW(''2025-05-01 10:00:00''::timestamp, %L::uuid, true)::sys_register_boundary, TRUE::%I)', v_d2, v_disc_rrw_bnd) INTO v_plan;
    v_cmp_buf := coalesce((v_plan #>> '{0,Plan,Shared Hit Blocks}')::numeric, 0) + coalesce((v_plan #>> '{0,Plan,Shared Read Blocks}')::numeric, 0);
    SELECT coalesce(sum((n->>'Actual Loops')::numeric), 0), coalesce(sum((n->>'Actual Rows')::numeric), 0) INTO v_bal_loops, v_bal_rows
      FROM jsonb_path_query(v_plan, 'strict $.** ? (@."Relation Name" == "rrw_stock$balance" && @."Actual Loops" > 0)') nodes(n);
    SELECT string_agg(n->>'Index Cond', ' | '), coalesce(sum((n->>'Actual Rows')::numeric), -1)
      INTO v_idx_cond, v_mov_rows
      FROM jsonb_path_query(v_plan, 'strict $.** ? (@."Index Name" == "ri_09ec_period_rec" && @."Actual Loops" > 0)') nodes(n);
    SELECT coalesce(sum((n->>'Rows Removed by Filter')::numeric), 0) INTO v_rem_filter
      FROM jsonb_path_query(v_plan, 'strict $.** ? (@."Relation Name" == "rrw_stock" && @."Actual Loops" > 0)') nodes(n);
    ASSERT v_bal_loops = 1 AND v_bal_rows = 1 AND v_mov_rows = 300 AND v_rem_filter = 0 AND v_idx_cond LIKE '%> ROW(%',
        format('W2R-16 symmetric short-tail compiled failed (bal=%s/%s rows=%s rem=%s cond=%s)', v_bal_rows, v_bal_loops, v_mov_rows, v_rem_filter, v_idx_cond);

    EXECUTE 'EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ' || v_rel_exec INTO v_plan;
    v_rel_buf := coalesce((v_plan #>> '{0,Plan,Shared Hit Blocks}')::numeric, 0) + coalesce((v_plan #>> '{0,Plan,Shared Read Blocks}')::numeric, 0);
    SELECT coalesce(sum((n->>'Actual Loops')::numeric), 0), coalesce(sum((n->>'Actual Rows')::numeric), 0) INTO v_bal_loops, v_bal_rows
      FROM jsonb_path_query(v_plan, 'strict $.** ? (@."Relation Name" == "rrw_stock$balance" && @."Actual Loops" > 0)') nodes(n);
    SELECT string_agg(n->>'Index Cond', ' | '), coalesce(sum((n->>'Actual Rows')::numeric), -1)
      INTO v_rel_idx_cond, v_rel_mov_rows
      FROM jsonb_path_query(v_plan, 'strict $.** ? (@."Index Name" == "ri_09ec_period_rec" && @."Actual Loops" > 0)') nodes(n);
    SELECT coalesce(sum((n->>'Rows Removed by Filter')::numeric), 0) INTO v_rel_rem_filter
      FROM jsonb_path_query(v_plan, 'strict $.** ? (@."Relation Name" == "rrw_stock" && @."Actual Loops" > 0)') nodes(n);
    ASSERT v_bal_loops = 1 AND v_bal_rows = 1 AND v_rel_mov_rows = 300 AND v_rel_rem_filter = 0 AND v_rel_idx_cond LIKE '%> ROW(%',
        format('W2R-16 symmetric short-tail relational failed (bal=%s/%s rows=%s rem=%s cond=%s)', v_bal_rows, v_bal_loops, v_rel_mov_rows, v_rel_rem_filter, v_rel_idx_cond);

    EXECUTE format(
        $q$
        WITH rel AS (SELECT (record_value).warehouse$, (record_value).quantity$ FROM (%s) r),
             cmp AS (SELECT warehouse$, quantity$ FROM balance(NULL::rrw_stock, ROW('2025-05-01 10:00:00'::timestamp, %L::uuid, true)::sys_register_boundary, TRUE::%I)),
             raw AS (
                 SELECT warehouse$, sum(CASE WHEN is_debit$ THEN quantity$::numeric ELSE -(quantity$::numeric) END)::sys_integer AS quantity$
                   FROM rrw_stock WHERE active$ AND (period$, recorder$) <= (timestamp '2025-05-01 10:00:00', %L::"rrw_document$_ref")
                  GROUP BY warehouse$
                 HAVING sum(CASE WHEN is_debit$ THEN quantity$::numeric ELSE -(quantity$::numeric) END) <> 0
             )
        SELECT (SELECT count(*) FROM (TABLE rel EXCEPT ALL TABLE raw) a)
             + (SELECT count(*) FROM (TABLE raw EXCEPT ALL TABLE rel) b)
             + (SELECT count(*) FROM (TABLE cmp EXCEPT ALL TABLE raw) c)
             + (SELECT count(*) FROM (TABLE raw EXCEPT ALL TABLE cmp) d)
        $q$,
        v_rel_exec, v_d2, v_disc_rrw_bnd, v_d2
    ) INTO v_diff;
    ASSERT v_diff = 0, format('W2R-16 symmetric short-tail EXCEPT ALL mismatch: %s', v_diff);
    RAISE NOTICE 'W2R-16 short-tail (30000/3/300) Incl: compiled(bal=%, rows=%, rem=%, buf=%), relational(bal=%, rows=%, rem=%, buf=%), EXCEPT ALL=0/0',
        v_bal_rows, v_mov_rows, v_rem_filter, v_cmp_buf, v_bal_rows, v_rel_mov_rows, v_rel_rem_filter, v_rel_buf;
    RESET ROLE;

    -- ------------------------------------------------------------------------
    -- 7d. W2R-17: Same skewed batches with 1 extra active row on an adjacent day
    --     (1) 300 / 30,000 / 3 on 2025-05-01 + 1 row on 2025-04-30, doc2 Excl -> 301 forward rows, bal=301
    --     (2) 30,000 / 3 / 300 on 2025-05-01 + 1 row on 2025-05-02, doc2 Incl -> 301 tail rows + 1 totals, bal=30003
    -- ------------------------------------------------------------------------
    v_d_adj := ('00000000-0000-4000-8000-00000009' || v_doc_suffix)::uuid;

    -- 7d-1. 300 / 30,000 / 3 + 1 row a day before (2025-04-30), Boundary(2025-05-01, doc2, Excluding)
    v_d1 := ('00000000-0000-4000-8000-00000001' || v_doc_suffix)::uuid;
    v_d2 := ('ffffffff-ffff-4fff-bfff-fffffffe' || v_doc_suffix)::uuid;
    v_d3 := ('ffffffff-ffff-4fff-bfff-ffffffff' || v_doc_suffix)::uuid;
    TRUNCATE rrw_stock, "rrw_stock$balance";
    INSERT INTO rrw_stock(period$, recorder$, rn$, active$, is_debit$, warehouse$, quantity$)
    SELECT timestamp '2025-04-30 10:00:00', v_d_adj::"rrw_document$_ref", 1, true, true, 'SKEW-MD-P', 1
    UNION ALL
    SELECT timestamp '2025-05-01 10:00:00', v_d1::"rrw_document$_ref", g, true, true, 'SKEW-MD-P', 1 FROM generate_series(1, 300) g
    UNION ALL
    SELECT timestamp '2025-05-01 10:00:00', v_d2::"rrw_document$_ref", g, true, true, 'SKEW-MD-P', 1 FROM generate_series(1, 30000) g
    UNION ALL
    SELECT timestamp '2025-05-01 10:00:00', v_d3::"rrw_document$_ref", g, true, true, 'SKEW-MD-P', 1 FROM generate_series(1, 3) g;
    CALL a_call_rebuild_register_auxiliary(v_rrw_id);
    ANALYZE rrw_stock;
    ANALYZE "rrw_stock$balance";
    ASSERT (SELECT quantity$ FROM "rrw_stock$balance" WHERE warehouse$ = 'SKEW-MD-P') = 30304;
    CALL a_set_register_balance_totals(v_rrw_id,NULL,NULL,false);

    SELECT out_sql, out_bindings INTO STRICT v_rel_sql, v_rel_bind
      FROM a_register_balance_relational_plan(v_rrw_bal_id, timestamp '2025-05-01 10:00:00', v_d2, false, '{}'::jsonb, NULL::text);
    v_rel_exec := replace(v_rel_sql, '$2', quote_literal(v_rel_bind::text) || '::jsonb');
    SET LOCAL ROLE r1_runtime;
    -- Warm compiled balance once after ANALYZE
    EXECUTE format('SELECT quantity$ FROM balance(NULL::rrw_stock, ROW(''2025-05-01 10:00:00''::timestamp, %L::uuid, false)::sys_register_boundary, TRUE::%I)', v_d2, v_disc_rrw_bnd) INTO STRICT v_qty_cmp;
    EXECUTE format('EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) SELECT * FROM balance(NULL::rrw_stock, ROW(''2025-05-01 10:00:00''::timestamp, %L::uuid, false)::sys_register_boundary, TRUE::%I)', v_d2, v_disc_rrw_bnd) INTO v_plan;
    v_cmp_buf := coalesce((v_plan #>> '{0,Plan,Shared Hit Blocks}')::numeric, 0) + coalesce((v_plan #>> '{0,Plan,Shared Read Blocks}')::numeric, 0);
    SELECT coalesce(sum((n->>'Actual Loops')::numeric), 0) INTO v_bal_loops
      FROM jsonb_path_query(v_plan, 'strict $.** ? (@."Relation Name" == "rrw_stock$balance" && @."Actual Loops" > 0)') nodes(n);
    SELECT string_agg(n->>'Index Cond', ' | '), coalesce(sum((n->>'Actual Rows')::numeric), -1)
      INTO v_idx_cond, v_mov_rows
      FROM jsonb_path_query(v_plan, 'strict $.** ? (@."Index Name" == "ri_09ec_period_rec" && @."Actual Loops" > 0)') nodes(n);
    SELECT coalesce(sum((n->>'Rows Removed by Filter')::numeric), 0) INTO v_rem_filter
      FROM jsonb_path_query(v_plan, 'strict $.** ? (@."Relation Name" == "rrw_stock" && @."Actual Loops" > 0)') nodes(n);
    ASSERT v_qty_cmp = 301 AND v_bal_loops = 0 AND v_mov_rows = 301 AND v_rem_filter = 0 AND v_idx_cond LIKE '%< ROW(%' AND v_cmp_buf <= 350,
        format('W2R-17 multi-day compiled Excl failed (qty=%s bal_loops=%s rows=%s rem=%s buf=%s cond=%s)',
               v_qty_cmp, v_bal_loops, v_mov_rows, v_rem_filter, v_cmp_buf, v_idx_cond);

    EXECUTE format('SELECT (record_value).quantity$ FROM (%s) r', v_rel_exec) INTO STRICT v_qty_rel;
    EXECUTE 'EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ' || v_rel_exec INTO v_plan;
    v_rel_buf := coalesce((v_plan #>> '{0,Plan,Shared Hit Blocks}')::numeric, 0) + coalesce((v_plan #>> '{0,Plan,Shared Read Blocks}')::numeric, 0);
    SELECT coalesce(sum((n->>'Actual Loops')::numeric), 0) INTO v_bal_loops
      FROM jsonb_path_query(v_plan, 'strict $.** ? (@."Relation Name" == "rrw_stock$balance" && @."Actual Loops" > 0)') nodes(n);
    SELECT string_agg(n->>'Index Cond', ' | '), coalesce(sum((n->>'Actual Rows')::numeric), -1)
      INTO v_rel_idx_cond, v_rel_mov_rows
      FROM jsonb_path_query(v_plan, 'strict $.** ? (@."Index Name" == "ri_09ec_period_rec" && @."Actual Loops" > 0)') nodes(n);
    SELECT coalesce(sum((n->>'Rows Removed by Filter')::numeric), 0) INTO v_rel_rem_filter
      FROM jsonb_path_query(v_plan, 'strict $.** ? (@."Relation Name" == "rrw_stock" && @."Actual Loops" > 0)') nodes(n);
    ASSERT v_qty_rel = 301 AND v_bal_loops = 0 AND v_rel_mov_rows = 301 AND v_rel_rem_filter = 0 AND v_rel_idx_cond LIKE '%< ROW(%' AND v_rel_buf - pg_temp.balance_selector_buffers(v_plan) <= 30,
        format('W2R-17 multi-day relational Excl failed (qty=%s bal_loops=%s rows=%s rem=%s buf=%s cond=%s)',
               v_qty_rel, v_bal_loops, v_rel_mov_rows, v_rel_rem_filter, v_rel_buf, v_rel_idx_cond);

    EXECUTE format(
        $q$
        WITH rel AS (SELECT (record_value).warehouse$, (record_value).quantity$ FROM (%s) r),
             cmp AS (SELECT warehouse$, quantity$ FROM balance(NULL::rrw_stock, ROW('2025-05-01 10:00:00'::timestamp, %L::uuid, false)::sys_register_boundary, TRUE::%I)),
             pos AS (SELECT warehouse$, quantity$ FROM balance(NULL::rrw_stock, ROW('2025-05-01 10:00:00'::timestamp, %L::uuid)::sys_register_document_position, TRUE::%I)),
             raw AS (
                 SELECT warehouse$, sum(CASE WHEN is_debit$ THEN quantity$::numeric ELSE -(quantity$::numeric) END)::sys_integer AS quantity$
                   FROM rrw_stock WHERE active$ AND (period$, recorder$) < (timestamp '2025-05-01 10:00:00', %L::"rrw_document$_ref")
                  GROUP BY warehouse$
                 HAVING sum(CASE WHEN is_debit$ THEN quantity$::numeric ELSE -(quantity$::numeric) END) <> 0
             )
        SELECT (SELECT count(*) FROM (TABLE rel EXCEPT ALL TABLE raw) a)
             + (SELECT count(*) FROM (TABLE raw EXCEPT ALL TABLE rel) b)
             + (SELECT count(*) FROM (TABLE cmp EXCEPT ALL TABLE raw) c)
             + (SELECT count(*) FROM (TABLE raw EXCEPT ALL TABLE cmp) d)
             + (SELECT count(*) FROM (TABLE pos EXCEPT ALL TABLE raw) e)
             + (SELECT count(*) FROM (TABLE raw EXCEPT ALL TABLE pos) f)
        $q$,
        v_rel_exec, v_d2, v_disc_rrw_bnd, v_d2, v_disc_rrw_pos, v_d2
    ) INTO v_diff;
    ASSERT v_diff = 0, format('W2R-17 multi-day Excl EXCEPT ALL mismatch: %s', v_diff);
    RAISE NOTICE 'W2R-17 multi-day prev-row (1+300/30000/3) Excl: qty=%, compiled(rows=%, rem=%, buf=%), relational(rows=%, rem=%, buf=%), EXCEPT ALL=0/0',
        v_qty_cmp, v_mov_rows, v_rem_filter, v_cmp_buf, v_rel_mov_rows, v_rel_rem_filter, v_rel_buf;
    RESET ROLE;
    CALL a_set_register_balance_totals(v_rrw_id,NULL);

    -- 7d-2. 30,000 / 3 / 300 + 1 row a day after (2025-05-02), Boundary(2025-05-01, doc2, Including)
    v_d1 := ('00000000-0000-4000-8000-00000001' || v_doc_suffix)::uuid;
    v_d2 := ('00000000-0000-4000-8000-00000002' || v_doc_suffix)::uuid;
    v_d3 := ('ffffffff-ffff-4fff-bfff-ffffffff' || v_doc_suffix)::uuid;
    TRUNCATE rrw_stock, "rrw_stock$balance";
    INSERT INTO rrw_stock(period$, recorder$, rn$, active$, is_debit$, warehouse$, quantity$)
    SELECT timestamp '2025-05-01 10:00:00', v_d1::"rrw_document$_ref", g, true, true, 'SKEW-MD-T', 1 FROM generate_series(1, 30000) g
    UNION ALL
    SELECT timestamp '2025-05-01 10:00:00', v_d2::"rrw_document$_ref", g, true, true, 'SKEW-MD-T', 1 FROM generate_series(1, 3) g
    UNION ALL
    SELECT timestamp '2025-05-01 10:00:00', v_d3::"rrw_document$_ref", g, true, true, 'SKEW-MD-T', 1 FROM generate_series(1, 300) g
    UNION ALL
    SELECT timestamp '2025-05-02 10:00:00', v_d_adj::"rrw_document$_ref", 1, true, true, 'SKEW-MD-T', 1;
    CALL a_call_rebuild_register_auxiliary(v_rrw_id);
    ANALYZE rrw_stock;
    ANALYZE "rrw_stock$balance";
    ASSERT (SELECT quantity$ FROM "rrw_stock$balance" WHERE warehouse$ = 'SKEW-MD-T') = 30304;

    SELECT out_sql, out_bindings INTO STRICT v_rel_sql, v_rel_bind
      FROM a_register_balance_relational_plan(v_rrw_bal_id, timestamp '2025-05-01 10:00:00', v_d2, true, '{}'::jsonb, NULL::text);
    v_rel_exec := replace(v_rel_sql, '$2', quote_literal(v_rel_bind::text) || '::jsonb');
    SET LOCAL ROLE r1_runtime;
    EXECUTE format('SELECT quantity$ FROM balance(NULL::rrw_stock, ROW(''2025-05-01 10:00:00''::timestamp, %L::uuid, true)::sys_register_boundary, TRUE::%I)', v_d2, v_disc_rrw_bnd) INTO STRICT v_qty_cmp;
    EXECUTE format('EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) SELECT * FROM balance(NULL::rrw_stock, ROW(''2025-05-01 10:00:00''::timestamp, %L::uuid, true)::sys_register_boundary, TRUE::%I)', v_d2, v_disc_rrw_bnd) INTO v_plan;
    v_cmp_buf := coalesce((v_plan #>> '{0,Plan,Shared Hit Blocks}')::numeric, 0) + coalesce((v_plan #>> '{0,Plan,Shared Read Blocks}')::numeric, 0);
    SELECT coalesce(sum((n->>'Actual Loops')::numeric), 0), coalesce(sum((n->>'Actual Rows')::numeric), 0) INTO v_bal_loops, v_bal_rows
      FROM jsonb_path_query(v_plan, 'strict $.** ? (@."Relation Name" == "rrw_stock$balance" && @."Actual Loops" > 0)') nodes(n);
    SELECT string_agg(n->>'Index Cond', ' | '), coalesce(sum((n->>'Actual Rows')::numeric), -1)
      INTO v_idx_cond, v_mov_rows
      FROM jsonb_path_query(v_plan, 'strict $.** ? (@."Index Name" == "ri_09ec_period_rec" && @."Actual Loops" > 0)') nodes(n);
    SELECT coalesce(sum((n->>'Rows Removed by Filter')::numeric), 0) INTO v_rem_filter
      FROM jsonb_path_query(v_plan, 'strict $.** ? (@."Relation Name" == "rrw_stock" && @."Actual Loops" > 0)') nodes(n);
    ASSERT v_qty_cmp = 30003 AND v_bal_loops = 1 AND v_bal_rows = 1 AND v_mov_rows = 301 AND v_rem_filter = 0 AND v_idx_cond LIKE '%> ROW(%' AND v_cmp_buf <= 400,
        format('W2R-17 multi-day compiled Incl failed (qty=%s bal=%s/%s rows=%s rem=%s buf=%s cond=%s)',
               v_qty_cmp, v_bal_rows, v_bal_loops, v_mov_rows, v_rem_filter, v_cmp_buf, v_idx_cond);

    EXECUTE format('SELECT (record_value).quantity$ FROM (%s) r', v_rel_exec) INTO STRICT v_qty_rel;
    EXECUTE 'EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ' || v_rel_exec INTO v_plan;
    v_rel_buf := coalesce((v_plan #>> '{0,Plan,Shared Hit Blocks}')::numeric, 0) + coalesce((v_plan #>> '{0,Plan,Shared Read Blocks}')::numeric, 0);
    SELECT coalesce(sum((n->>'Actual Loops')::numeric), 0), coalesce(sum((n->>'Actual Rows')::numeric), 0) INTO v_bal_loops, v_bal_rows
      FROM jsonb_path_query(v_plan, 'strict $.** ? (@."Relation Name" == "rrw_stock$balance" && @."Actual Loops" > 0)') nodes(n);
    SELECT string_agg(n->>'Index Cond', ' | '), coalesce(sum((n->>'Actual Rows')::numeric), -1)
      INTO v_rel_idx_cond, v_rel_mov_rows
      FROM jsonb_path_query(v_plan, 'strict $.** ? (@."Index Name" == "ri_09ec_period_rec" && @."Actual Loops" > 0)') nodes(n);
    SELECT coalesce(sum((n->>'Rows Removed by Filter')::numeric), 0) INTO v_rel_rem_filter
      FROM jsonb_path_query(v_plan, 'strict $.** ? (@."Relation Name" == "rrw_stock" && @."Actual Loops" > 0)') nodes(n);
    ASSERT v_qty_rel = 30003 AND v_bal_loops = 1 AND v_bal_rows = 1 AND v_rel_mov_rows = 301 AND v_rel_rem_filter = 0 AND v_rel_idx_cond LIKE '%> ROW(%' AND v_rel_buf - pg_temp.balance_selector_buffers(v_plan) <= 30,
        format('W2R-17 multi-day relational Incl failed (qty=%s bal=%s/%s rows=%s rem=%s buf=%s cond=%s)',
               v_qty_rel, v_bal_rows, v_bal_loops, v_rel_mov_rows, v_rel_rem_filter, v_rel_buf, v_rel_idx_cond);

    EXECUTE format(
        $q$
        WITH rel AS (SELECT (record_value).warehouse$, (record_value).quantity$ FROM (%s) r),
             cmp AS (SELECT warehouse$, quantity$ FROM balance(NULL::rrw_stock, ROW('2025-05-01 10:00:00'::timestamp, %L::uuid, true)::sys_register_boundary, TRUE::%I)),
             raw AS (
                 SELECT warehouse$, sum(CASE WHEN is_debit$ THEN quantity$::numeric ELSE -(quantity$::numeric) END)::sys_integer AS quantity$
                   FROM rrw_stock WHERE active$ AND (period$, recorder$) <= (timestamp '2025-05-01 10:00:00', %L::"rrw_document$_ref")
                  GROUP BY warehouse$
                 HAVING sum(CASE WHEN is_debit$ THEN quantity$::numeric ELSE -(quantity$::numeric) END) <> 0
             )
        SELECT (SELECT count(*) FROM (TABLE rel EXCEPT ALL TABLE raw) a)
             + (SELECT count(*) FROM (TABLE raw EXCEPT ALL TABLE rel) b)
             + (SELECT count(*) FROM (TABLE cmp EXCEPT ALL TABLE raw) c)
             + (SELECT count(*) FROM (TABLE raw EXCEPT ALL TABLE cmp) d)
        $q$,
        v_rel_exec, v_d2, v_disc_rrw_bnd, v_d2
    ) INTO v_diff;
    ASSERT v_diff = 0, format('W2R-17 multi-day Incl EXCEPT ALL mismatch: %s', v_diff);
    RAISE NOTICE 'W2R-17 multi-day next-row (30000/3/300+1) Incl: qty=%, compiled(bal=%, rows=%, rem=%, buf=%), relational(bal=%, rows=%, rem=%, buf=%), EXCEPT ALL=0/0',
        v_qty_cmp, v_bal_rows, v_mov_rows, v_rem_filter, v_cmp_buf, v_bal_rows, v_rel_mov_rows, v_rel_rem_filter, v_rel_buf;
    RESET ROLE;

    -- ------------------------------------------------------------------------
    -- 7e. W2R-20 (synthetic 4,200 totals keys): 80,000 rows day before (2025-04-30),
    --     1 row at doc2 (2025-05-01), 300 rows same second after doc2,
    --     Boundary(doc2, Including) -> tail 300 movements + 4,200 totals!
    -- ------------------------------------------------------------------------
    v_d1 := ('00000000-0000-4000-8000-00000001' || v_doc_suffix)::uuid;
    v_d2 := ('00000000-0000-4000-8000-00000002' || v_doc_suffix)::uuid;
    v_d3 := ('00000000-0000-4000-8000-00000003' || v_doc_suffix)::uuid;
    TRUNCATE rrw_stock, "rrw_stock$balance";
    INSERT INTO rrw_stock(period$, recorder$, rn$, active$, is_debit$, warehouse$, quantity$)
    SELECT timestamp '2025-04-30 10:00:00', v_d1::"rrw_document$_ref", g, true, true,
           'W20-' || lpad((((g - 1) % 4200) + 1)::text, 4, '0'), 1
      FROM generate_series(1, 80000) g
    UNION ALL
    SELECT timestamp '2025-05-01 10:00:00', v_d2::"rrw_document$_ref", 1, true, true, 'W20-0001', 1
    UNION ALL
    SELECT timestamp '2025-05-01 10:00:00', v_d3::"rrw_document$_ref", g, true, true,
           'W20-' || lpad((((g - 1) % 300) + 1)::text, 4, '0'), 1
      FROM generate_series(1, 300) g;
    CALL a_call_rebuild_register_auxiliary(v_rrw_id);
    ANALYZE rrw_stock;
    ANALYZE "rrw_stock$balance";
    ASSERT (SELECT count(*) FROM "rrw_stock$balance") = 4200,
        format('W2R-20 synthetic expected 4200 totals rows, got %s', (SELECT count(*) FROM "rrw_stock$balance"));

    SELECT out_sql, out_bindings INTO STRICT v_rel_sql, v_rel_bind
      FROM a_register_balance_relational_plan(v_rrw_bal_id, timestamp '2025-05-01 10:00:00', v_d2, true, '{}'::jsonb, NULL::text);
    v_rel_exec := replace(v_rel_sql, '$2', quote_literal(v_rel_bind::text) || '::jsonb');
    SET LOCAL ROLE r1_runtime;
    v_pref := (a_register_balance_period(v_rrw_oid, v_rrw_bal_oid, timestamp '2025-05-01 10:00:00', v_d2, true)).use_tail;
    ASSERT v_pref IS TRUE, format('W2R-20 synthetic 4200-totals expected use_tail=true, got %s', v_pref);
    EXECUTE 'EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) SELECT a_register_balance_period($1, $2, timestamp ''2025-05-01 10:00:00'', $3, true)'
      INTO v_plan USING v_rrw_oid, v_rrw_bal_oid, v_d2;
    v_pref_ms := (v_plan #>> '{0,Execution Time}')::numeric;
    v_pref_buf := coalesce((v_plan #>> '{0,Plan,Shared Hit Blocks}')::numeric, 0) + coalesce((v_plan #>> '{0,Plan,Shared Read Blocks}')::numeric, 0);

    EXECUTE format('SELECT count(*) FROM balance(NULL::rrw_stock, ROW(''2025-05-01 10:00:00''::timestamp, %L::uuid, true)::sys_register_boundary, TRUE::%I)', v_d2, v_disc_rrw_bnd) INTO v_cnt;
    EXECUTE format('EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) SELECT * FROM balance(NULL::rrw_stock, ROW(''2025-05-01 10:00:00''::timestamp, %L::uuid, true)::sys_register_boundary, TRUE::%I)', v_d2, v_disc_rrw_bnd) INTO v_plan;
    v_cmp_ms := (v_plan #>> '{0,Execution Time}')::numeric;
    v_cmp_buf := coalesce((v_plan #>> '{0,Plan,Shared Hit Blocks}')::numeric, 0) + coalesce((v_plan #>> '{0,Plan,Shared Read Blocks}')::numeric, 0);
    SELECT coalesce(sum((n->>'Actual Loops')::numeric), 0), coalesce(sum((n->>'Actual Rows')::numeric), 0) INTO v_bal_loops, v_bal_rows
      FROM jsonb_path_query(v_plan, 'strict $.** ? (@."Relation Name" == "rrw_stock$balance" && @."Actual Loops" > 0)') nodes(n);
    SELECT string_agg(n->>'Index Cond', ' | '), coalesce(sum((n->>'Actual Rows')::numeric), -1)
      INTO v_idx_cond, v_mov_rows
      FROM jsonb_path_query(v_plan, 'strict $.** ? (@."Index Name" == "ri_09ec_period_rec" && @."Actual Loops" > 0)') nodes(n);
    SELECT coalesce(sum((n->>'Rows Removed by Filter')::numeric), 0) INTO v_rem_filter
      FROM jsonb_path_query(v_plan, 'strict $.** ? (@."Relation Name" == "rrw_stock" && @."Actual Loops" > 0)') nodes(n);
    ASSERT v_cnt = 4200 AND v_bal_loops = 1 AND v_bal_rows = 4200 AND v_mov_rows = 300 AND v_rem_filter = 0 AND v_idx_cond LIKE '%> ROW(%',
        format('W2R-20 synthetic compiled failed (cnt=%s bal=%s/%s mov=%s rem=%s buf=%s cond=%s)',
               v_cnt, v_bal_rows, v_bal_loops, v_mov_rows, v_rem_filter, v_cmp_buf, v_idx_cond);

    EXECUTE format('SELECT count(*) FROM (%s) r', v_rel_exec) INTO v_cnt;
    EXECUTE 'EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ' || v_rel_exec INTO v_plan;
    v_rel_ms := (v_plan #>> '{0,Execution Time}')::numeric;
    v_rel_buf := coalesce((v_plan #>> '{0,Plan,Shared Hit Blocks}')::numeric, 0) + coalesce((v_plan #>> '{0,Plan,Shared Read Blocks}')::numeric, 0);
    SELECT coalesce(sum((n->>'Actual Loops')::numeric), 0), coalesce(sum((n->>'Actual Rows')::numeric), 0) INTO v_bal_loops, v_rel_bal_rows
      FROM jsonb_path_query(v_plan, 'strict $.** ? (@."Relation Name" == "rrw_stock$balance" && @."Actual Loops" > 0)') nodes(n);
    SELECT string_agg(n->>'Index Cond', ' | '), coalesce(sum((n->>'Actual Rows')::numeric), -1)
      INTO v_rel_idx_cond, v_rel_mov_rows
      FROM jsonb_path_query(v_plan, 'strict $.** ? (@."Index Name" == "ri_09ec_period_rec" && @."Actual Loops" > 0)') nodes(n);
    SELECT coalesce(sum((n->>'Rows Removed by Filter')::numeric), 0) INTO v_rel_rem_filter
      FROM jsonb_path_query(v_plan, 'strict $.** ? (@."Relation Name" == "rrw_stock" && @."Actual Loops" > 0)') nodes(n);
    ASSERT v_cnt = 4200 AND v_bal_loops = 1 AND v_rel_bal_rows = 4200 AND v_rel_mov_rows = 300 AND v_rel_rem_filter = 0 AND v_rel_idx_cond LIKE '%> ROW(%' AND v_rel_buf - pg_temp.balance_selector_buffers(v_plan) <= 120,
        format('W2R-20 synthetic relational failed (cnt=%s bal=%s/%s mov=%s rem=%s buf=%s cond=%s)',
               v_cnt, v_rel_bal_rows, v_bal_loops, v_rel_mov_rows, v_rel_rem_filter, v_rel_buf, v_rel_idx_cond);

    EXECUTE format(
        $q$
        WITH rel AS (SELECT (record_value).warehouse$, (record_value).quantity$ FROM (%s) r),
             cmp AS (SELECT warehouse$, quantity$ FROM balance(NULL::rrw_stock, ROW('2025-05-01 10:00:00'::timestamp, %L::uuid, true)::sys_register_boundary, TRUE::%I)),
             raw AS (
                 SELECT warehouse$, sum(CASE WHEN is_debit$ THEN quantity$::numeric ELSE -(quantity$::numeric) END)::sys_integer AS quantity$
                   FROM rrw_stock WHERE active$ AND (period$, recorder$) <= (timestamp '2025-05-01 10:00:00', %L::"rrw_document$_ref")
                  GROUP BY warehouse$
                 HAVING sum(CASE WHEN is_debit$ THEN quantity$::numeric ELSE -(quantity$::numeric) END) <> 0
             )
        SELECT (SELECT count(*) FROM (TABLE rel EXCEPT ALL TABLE raw) a)
             + (SELECT count(*) FROM (TABLE raw EXCEPT ALL TABLE rel) b)
             + (SELECT count(*) FROM (TABLE cmp EXCEPT ALL TABLE raw) c)
             + (SELECT count(*) FROM (TABLE raw EXCEPT ALL TABLE cmp) d)
        $q$,
        v_rel_exec, v_d2, v_disc_rrw_bnd, v_d2
    ) INTO v_diff;
    ASSERT v_diff = 0, format('W2R-20 synthetic 4200-totals EXCEPT ALL mismatch: %s', v_diff);
    RAISE NOTICE 'W2R-20 synthetic 4200-totals (80000+1+300) Incl: use_tail(% ms, % buf), compiled(bal=%, mov=%, % ms, % buf), relational(bal=%, mov=%, % ms, % buf), EXCEPT ALL=0/0',
        v_pref_ms, v_pref_buf, v_bal_rows, v_mov_rows, v_cmp_ms, v_cmp_buf,
        v_rel_bal_rows, v_rel_mov_rows, v_rel_ms, v_rel_buf;
    RESET ROLE;

    -- ------------------------------------------------------------------------
    -- 7f. W2R-24:
    --     (1) Saturated single boundary doc (4,097 rows) over 80,000 prior movements
    --         and 3,000 tail movements (4,200 totals keys), Boundary(doc2, Incl)
    --         -> skip the boundary doc and subtract the 3,000 later movements.
    --     (2) All-unique keys (4,200 early + 1 boundary doc + 2,000 later = 6,201 totals),
    --         Boundary(doc2, Incl) without current totals -> read the indexed prefix
    --         (4,201 movements, 0 totals).
    -- ------------------------------------------------------------------------
    -- 7f-1. W2R-24a: 80,000 prior + 4,097 boundary doc + 3,000 tail (4,200 totals keys)
    TRUNCATE rrw_stock, "rrw_stock$balance";
    INSERT INTO rrw_stock(period$, recorder$, rn$, active$, is_debit$, warehouse$, quantity$)
    SELECT timestamp '2025-04-30 10:00:00', v_d1::"rrw_document$_ref", g, true, true,
           'W24-' || lpad((((g - 1) % 4200) + 1)::text, 4, '0'), 1
      FROM generate_series(1, 80000) g
    UNION ALL
    SELECT timestamp '2025-05-01 10:00:00', v_d2::"rrw_document$_ref", g, true, true,
           'W24-' || lpad((((g - 1) % 4200) + 1)::text, 4, '0'), 1
      FROM generate_series(1, 4097) g
    UNION ALL
    SELECT timestamp '2025-05-01 10:00:00', v_d3::"rrw_document$_ref", g, true, true,
           'W24-' || lpad((((g - 1) % 4200) + 1)::text, 4, '0'), 1
      FROM generate_series(1, 3000) g;
    CALL a_call_rebuild_register_auxiliary(v_rrw_id);
    ANALYZE rrw_stock;
    ANALYZE "rrw_stock$balance";
    ASSERT (SELECT count(*) FROM "rrw_stock$balance") = 4200;

    SELECT out_sql, out_bindings INTO STRICT v_rel_sql, v_rel_bind
      FROM a_register_balance_relational_plan(v_rrw_bal_id, timestamp '2025-05-01 10:00:00', v_d2, true, '{}'::jsonb, NULL::text);
    v_rel_exec := replace(v_rel_sql, '$2', quote_literal(v_rel_bind::text) || '::jsonb');
    SET LOCAL ROLE r1_runtime;
    v_pref := (a_register_balance_period(v_rrw_oid, v_rrw_bal_oid, timestamp '2025-05-01 10:00:00', v_d2, true)).use_tail;
    ASSERT v_pref IS TRUE, format('W2R-24a saturated boundary doc expected use_tail=true, got %s', v_pref);
    EXECUTE 'EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) SELECT a_register_balance_period($1, $2, timestamp ''2025-05-01 10:00:00'', $3, true)'
      INTO v_plan USING v_rrw_oid, v_rrw_bal_oid, v_d2;
    v_pref_ms := (v_plan #>> '{0,Execution Time}')::numeric;
    v_pref_buf := coalesce((v_plan #>> '{0,Plan,Shared Hit Blocks}')::numeric, 0) + coalesce((v_plan #>> '{0,Plan,Shared Read Blocks}')::numeric, 0);

    EXECUTE format('SELECT count(*) FROM balance(NULL::rrw_stock, ROW(''2025-05-01 10:00:00''::timestamp, %L::uuid, true)::sys_register_boundary, TRUE::%I)', v_d2, v_disc_rrw_bnd) INTO v_cnt;
    EXECUTE format('EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) SELECT * FROM balance(NULL::rrw_stock, ROW(''2025-05-01 10:00:00''::timestamp, %L::uuid, true)::sys_register_boundary, TRUE::%I)', v_d2, v_disc_rrw_bnd) INTO v_plan;
    v_cmp_ms := (v_plan #>> '{0,Execution Time}')::numeric;
    v_cmp_buf := coalesce((v_plan #>> '{0,Plan,Shared Hit Blocks}')::numeric, 0) + coalesce((v_plan #>> '{0,Plan,Shared Read Blocks}')::numeric, 0);
    SELECT coalesce(sum((n->>'Actual Loops')::numeric), 0), coalesce(sum((n->>'Actual Rows')::numeric), 0) INTO v_bal_loops, v_bal_rows
      FROM jsonb_path_query(v_plan, 'strict $.** ? (@."Relation Name" == "rrw_stock$balance" && @."Actual Loops" > 0)') nodes(n);
    SELECT string_agg(n->>'Index Cond', ' | '), coalesce(sum((n->>'Actual Rows')::numeric), -1)
      INTO v_idx_cond, v_mov_rows
      FROM jsonb_path_query(v_plan, 'strict $.** ? (@."Index Name" == "ri_09ec_period_rec" && @."Actual Loops" > 0)') nodes(n);
    SELECT coalesce(sum((n->>'Rows Removed by Filter')::numeric), 0) INTO v_rem_filter
      FROM jsonb_path_query(v_plan, 'strict $.** ? (@."Relation Name" == "rrw_stock" && @."Actual Loops" > 0)') nodes(n);
    ASSERT v_cnt = 4200 AND v_bal_loops = 1 AND v_bal_rows = 4200 AND v_mov_rows = 3000 AND v_rem_filter = 0 AND v_idx_cond LIKE '%> ROW(%',
        format('W2R-24a compiled failed (cnt=%s bal=%s/%s mov=%s rem=%s buf=%s cond=%s)',
               v_cnt, v_bal_rows, v_bal_loops, v_mov_rows, v_rem_filter, v_cmp_buf, v_idx_cond);

    EXECUTE format('SELECT count(*) FROM (%s) r', v_rel_exec) INTO v_cnt;
    EXECUTE 'EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ' || v_rel_exec INTO v_plan;
    v_rel_ms := (v_plan #>> '{0,Execution Time}')::numeric;
    v_rel_buf := coalesce((v_plan #>> '{0,Plan,Shared Hit Blocks}')::numeric, 0) + coalesce((v_plan #>> '{0,Plan,Shared Read Blocks}')::numeric, 0);
    SELECT coalesce(sum((n->>'Actual Loops')::numeric), 0), coalesce(sum((n->>'Actual Rows')::numeric), 0) INTO v_bal_loops, v_rel_bal_rows
      FROM jsonb_path_query(v_plan, 'strict $.** ? (@."Relation Name" == "rrw_stock$balance" && @."Actual Loops" > 0)') nodes(n);
    SELECT string_agg(n->>'Index Cond', ' | '), coalesce(sum((n->>'Actual Rows')::numeric), -1)
      INTO v_rel_idx_cond, v_rel_mov_rows
      FROM jsonb_path_query(v_plan, 'strict $.** ? (@."Index Name" == "ri_09ec_period_rec" && @."Actual Loops" > 0)') nodes(n);
    SELECT coalesce(sum((n->>'Rows Removed by Filter')::numeric), 0) INTO v_rel_rem_filter
      FROM jsonb_path_query(v_plan, 'strict $.** ? (@."Relation Name" == "rrw_stock" && @."Actual Loops" > 0)') nodes(n);
    ASSERT v_cnt = 4200 AND v_bal_loops = 1 AND v_rel_bal_rows = 4200 AND v_rel_mov_rows = 3000 AND v_rel_rem_filter = 0 AND v_rel_idx_cond LIKE '%> ROW(%' AND v_rel_buf - pg_temp.balance_selector_buffers(v_plan) <= 250,
        format('W2R-24a relational failed (cnt=%s bal=%s/%s mov=%s rem=%s buf=%s cond=%s)',
               v_cnt, v_rel_bal_rows, v_bal_loops, v_rel_mov_rows, v_rel_rem_filter, v_rel_buf, v_rel_idx_cond);

    EXECUTE format(
        $q$
        WITH rel AS (SELECT (record_value).warehouse$, (record_value).quantity$ FROM (%s) r),
             cmp AS (SELECT warehouse$, quantity$ FROM balance(NULL::rrw_stock, ROW('2025-05-01 10:00:00'::timestamp, %L::uuid, true)::sys_register_boundary, TRUE::%I)),
             raw AS (
                 SELECT warehouse$, sum(CASE WHEN is_debit$ THEN quantity$::numeric ELSE -(quantity$::numeric) END)::sys_integer AS quantity$
                   FROM rrw_stock WHERE active$ AND (period$, recorder$) <= (timestamp '2025-05-01 10:00:00', %L::"rrw_document$_ref")
                  GROUP BY warehouse$
                 HAVING sum(CASE WHEN is_debit$ THEN quantity$::numeric ELSE -(quantity$::numeric) END) <> 0
             )
        SELECT (SELECT count(*) FROM (TABLE rel EXCEPT ALL TABLE raw) a)
             + (SELECT count(*) FROM (TABLE raw EXCEPT ALL TABLE rel) b)
             + (SELECT count(*) FROM (TABLE cmp EXCEPT ALL TABLE raw) c)
             + (SELECT count(*) FROM (TABLE raw EXCEPT ALL TABLE cmp) d)
        $q$,
        v_rel_exec, v_d2, v_disc_rrw_bnd, v_d2
    ) INTO v_diff;
    ASSERT v_diff = 0, format('W2R-24a EXCEPT ALL mismatch: %s', v_diff);
    RAISE NOTICE 'W2R-24a saturated boundary doc (80000+4097+3000, 4200 tot) Incl: use_tail(% ms, % buf), compiled(bal=%, mov=%, % ms, % buf), relational(bal=%, mov=%, % ms, % buf), EXCEPT ALL=0/0',
        v_pref_ms, v_pref_buf, v_bal_rows, v_mov_rows, v_cmp_ms, v_cmp_buf,
        v_rel_bal_rows, v_rel_mov_rows, v_rel_ms, v_rel_buf;
    RESET ROLE;

    -- 7f-2. W2R-24b: 6,201 all-unique keys, explicitly request the indexed forward path without present totals.
    TRUNCATE rrw_stock, "rrw_stock$balance";
    INSERT INTO rrw_stock(period$, recorder$, rn$, active$, is_debit$, warehouse$, quantity$)
    SELECT timestamp '2025-04-30 10:00:00', v_d1::"rrw_document$_ref", g, true, true,
           'U24-' || lpad(g::text, 5, '0'), 1
      FROM generate_series(1, 4200) g
    UNION ALL
    SELECT timestamp '2025-05-01 10:00:00', v_d2::"rrw_document$_ref", 1, true, true, 'U24-04201', 1
    UNION ALL
    SELECT timestamp '2025-05-01 10:00:00', v_d3::"rrw_document$_ref", g, true, true,
           'U24-' || lpad((4201 + g)::text, 5, '0'), 1
      FROM generate_series(1, 2000) g;
    CALL a_call_rebuild_register_auxiliary(v_rrw_id);
    ANALYZE rrw_stock;
    ANALYZE "rrw_stock$balance";
    ASSERT (SELECT count(*) FROM "rrw_stock$balance") = 6201;
    CALL a_set_register_balance_totals(v_rrw_id,NULL,NULL,false);

    SELECT out_sql, out_bindings INTO STRICT v_rel_sql, v_rel_bind
      FROM a_register_balance_relational_plan(v_rrw_bal_id, timestamp '2025-05-01 10:00:00', v_d2, true, '{}'::jsonb, NULL::text);
    v_rel_exec := replace(v_rel_sql, '$2', quote_literal(v_rel_bind::text) || '::jsonb');
    SET LOCAL ROLE r1_runtime;
    v_pref := (a_register_balance_period(v_rrw_oid, v_rrw_bal_oid, timestamp '2025-05-01 10:00:00', v_d2, true)).use_tail;
    ASSERT v_pref IS FALSE, format('W2R-24b unique-key 6201 totals expected use_tail=false, got %s', v_pref);
    EXECUTE 'EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) SELECT a_register_balance_period($1, $2, timestamp ''2025-05-01 10:00:00'', $3, true)'
      INTO v_plan USING v_rrw_oid, v_rrw_bal_oid, v_d2;
    v_pref_ms := (v_plan #>> '{0,Execution Time}')::numeric;
    v_pref_buf := coalesce((v_plan #>> '{0,Plan,Shared Hit Blocks}')::numeric, 0) + coalesce((v_plan #>> '{0,Plan,Shared Read Blocks}')::numeric, 0);

    EXECUTE format('SELECT count(*) FROM balance(NULL::rrw_stock, ROW(''2025-05-01 10:00:00''::timestamp, %L::uuid, true)::sys_register_boundary, TRUE::%I)', v_d2, v_disc_rrw_bnd) INTO v_cnt;
    EXECUTE format('EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) SELECT * FROM balance(NULL::rrw_stock, ROW(''2025-05-01 10:00:00''::timestamp, %L::uuid, true)::sys_register_boundary, TRUE::%I)', v_d2, v_disc_rrw_bnd) INTO v_plan;
    v_cmp_ms := (v_plan #>> '{0,Execution Time}')::numeric;
    v_cmp_buf := coalesce((v_plan #>> '{0,Plan,Shared Hit Blocks}')::numeric, 0) + coalesce((v_plan #>> '{0,Plan,Shared Read Blocks}')::numeric, 0);
    SELECT coalesce(sum((n->>'Actual Loops')::numeric), 0) INTO v_bal_loops
      FROM jsonb_path_query(v_plan, 'strict $.** ? (@."Relation Name" == "rrw_stock$balance" && @."Actual Loops" > 0)') nodes(n);
    SELECT string_agg(n->>'Index Cond', ' | '), coalesce(sum((n->>'Actual Rows')::numeric), -1)
      INTO v_idx_cond, v_mov_rows
      FROM jsonb_path_query(v_plan, 'strict $.** ? (@."Index Name" == "ri_09ec_period_rec" && @."Actual Loops" > 0)') nodes(n);
    SELECT coalesce(sum((n->>'Rows Removed by Filter')::numeric), 0) INTO v_rem_filter
      FROM jsonb_path_query(v_plan, 'strict $.** ? (@."Relation Name" == "rrw_stock" && @."Actual Loops" > 0)') nodes(n);
    ASSERT v_cnt = 4201 AND v_bal_loops = 0 AND v_mov_rows = 4201 AND v_rem_filter = 0 AND v_idx_cond LIKE '%<= ROW(%',
        format('W2R-24b compiled failed (cnt=%s bal_loops=%s mov=%s rem=%s buf=%s cond=%s)',
               v_cnt, v_bal_loops, v_mov_rows, v_rem_filter, v_cmp_buf, v_idx_cond);

    EXECUTE format('SELECT count(*) FROM (%s) r', v_rel_exec) INTO v_cnt;
    EXECUTE 'EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ' || v_rel_exec INTO v_plan;
    v_rel_ms := (v_plan #>> '{0,Execution Time}')::numeric;
    v_rel_buf := coalesce((v_plan #>> '{0,Plan,Shared Hit Blocks}')::numeric, 0) + coalesce((v_plan #>> '{0,Plan,Shared Read Blocks}')::numeric, 0);
    SELECT coalesce(sum((n->>'Actual Loops')::numeric), 0) INTO v_bal_loops
      FROM jsonb_path_query(v_plan, 'strict $.** ? (@."Relation Name" == "rrw_stock$balance" && @."Actual Loops" > 0)') nodes(n);
    SELECT string_agg(n->>'Index Cond', ' | '), coalesce(sum((n->>'Actual Rows')::numeric), -1)
      INTO v_rel_idx_cond, v_rel_mov_rows
      FROM jsonb_path_query(v_plan, 'strict $.** ? (@."Index Name" == "ri_09ec_period_rec" && @."Actual Loops" > 0)') nodes(n);
    SELECT coalesce(sum((n->>'Rows Removed by Filter')::numeric), 0) INTO v_rel_rem_filter
      FROM jsonb_path_query(v_plan, 'strict $.** ? (@."Relation Name" == "rrw_stock" && @."Actual Loops" > 0)') nodes(n);
    ASSERT v_cnt = 4201 AND v_bal_loops = 0 AND v_rel_mov_rows = 4201 AND v_rel_rem_filter = 0 AND v_rel_idx_cond LIKE '%<= ROW(%' AND v_rel_buf - pg_temp.balance_selector_buffers(v_plan) <= 150,
        format('W2R-24b relational failed (cnt=%s bal_loops=%s mov=%s rem=%s buf=%s cond=%s)',
               v_cnt, v_bal_loops, v_rel_mov_rows, v_rel_rem_filter, v_rel_buf, v_rel_idx_cond);

    EXECUTE format(
        $q$
        WITH rel AS (SELECT (record_value).warehouse$, (record_value).quantity$ FROM (%s) r),
             cmp AS (SELECT warehouse$, quantity$ FROM balance(NULL::rrw_stock, ROW('2025-05-01 10:00:00'::timestamp, %L::uuid, true)::sys_register_boundary, TRUE::%I)),
             raw AS (
                 SELECT warehouse$, sum(CASE WHEN is_debit$ THEN quantity$::numeric ELSE -(quantity$::numeric) END)::sys_integer AS quantity$
                   FROM rrw_stock WHERE active$ AND (period$, recorder$) <= (timestamp '2025-05-01 10:00:00', %L::"rrw_document$_ref")
                  GROUP BY warehouse$
                 HAVING sum(CASE WHEN is_debit$ THEN quantity$::numeric ELSE -(quantity$::numeric) END) <> 0
             )
        SELECT (SELECT count(*) FROM (TABLE rel EXCEPT ALL TABLE raw) a)
             + (SELECT count(*) FROM (TABLE raw EXCEPT ALL TABLE rel) b)
             + (SELECT count(*) FROM (TABLE cmp EXCEPT ALL TABLE raw) c)
             + (SELECT count(*) FROM (TABLE raw EXCEPT ALL TABLE cmp) d)
        $q$,
        v_rel_exec, v_d2, v_disc_rrw_bnd, v_d2
    ) INTO v_diff;
    ASSERT v_diff = 0, format('W2R-24b EXCEPT ALL mismatch: %s', v_diff);
    RAISE NOTICE 'W2R-24b unique-key (4200+1+2000, 6201 tot) Incl: use_tail(% ms, % buf), compiled(bal_loops=0, mov=%, % ms, % buf), relational(bal_loops=0, mov=%, % ms, % buf), EXCEPT ALL=0/0',
        v_pref_ms, v_pref_buf, v_mov_rows, v_cmp_ms, v_cmp_buf,
        v_rel_mov_rows, v_rel_ms, v_rel_buf;
    RESET ROLE;
    CALL a_set_register_balance_totals(v_rrw_id,NULL);

    -- ------------------------------------------------------------------------
    -- 7g. W2R-26: Disjoint UUIDv7 recorder prefixes at one timestamp (gap > bigint)
    --     4,801 active receipts of 1 on one warehouse at 2025-05-01 12:00:00:
    --     1 early UUIDv7 recorder + 4,800 sequential late UUIDv7 recorders.
    --     Boundary at 4,500th late recorder:
    --       - Boundary(Incl): qty=4,501 (tail: 300 mov + 1 total)
    --       - Boundary(Excl): qty=4,500 (tail: 301 mov + 1 total)
    --       - DocumentPosition: qty=4,500 (tail: 301 mov + 1 total)
    --     Must NEVER raise 22003 bigint out of range in use_tail, compiled Balance,
    --     or a_register_balance_relational_plan, with two-way EXCEPT ALL = 0/0.
    -- ------------------------------------------------------------------------
    v_d1 := ('01900000-0000-7000-8000-00000001' || v_doc_suffix)::uuid;
    v_d2 := ('0199bb10-0004-7000-8000-' || lpad(to_hex(4500), 8, '0') || v_doc_suffix)::uuid;
    TRUNCATE rrw_stock, "rrw_stock$balance";
    INSERT INTO rrw_stock(period$, recorder$, rn$, active$, is_debit$, warehouse$, quantity$)
    SELECT timestamp '2025-05-01 12:00:00', v_d1::"rrw_document$_ref", 1, true, true, 'W26-GAP', 1
    UNION ALL
    SELECT timestamp '2025-05-01 12:00:00',
           ('0199bb10-0004-7000-8000-' || lpad(to_hex(g), 8, '0') || v_doc_suffix)::"rrw_document$_ref",
           1, true, true, 'W26-GAP', 1
      FROM generate_series(1, 4800) g;
    CALL a_call_rebuild_register_auxiliary(v_rrw_id);
    ANALYZE rrw_stock;
    ANALYZE "rrw_stock$balance";
    ASSERT (SELECT quantity$ FROM "rrw_stock$balance" WHERE warehouse$ = 'W26-GAP') = 4801;

    -- 7g-1. Boundary(doc_4500, Including) -> qty=4,501, tail=300 mov + 1 total
    SELECT out_sql, out_bindings INTO STRICT v_rel_sql, v_rel_bind
      FROM a_register_balance_relational_plan(v_rrw_bal_id, timestamp '2025-05-01 12:00:00', v_d2, true, '{}'::jsonb, NULL::text);
    v_rel_exec := replace(v_rel_sql, '$2', quote_literal(v_rel_bind::text) || '::jsonb');
    SET LOCAL ROLE r1_runtime;
    v_pref := (a_register_balance_period(v_rrw_oid, v_rrw_bal_oid, timestamp '2025-05-01 12:00:00', v_d2, true)).use_tail;
    ASSERT v_pref IS TRUE, format('W2R-26 Incl expected use_tail=true, got %s', v_pref);
    EXECUTE 'EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) SELECT a_register_balance_period($1, $2, timestamp ''2025-05-01 12:00:00'', $3, true)'
      INTO v_plan USING v_rrw_oid, v_rrw_bal_oid, v_d2;
    v_pref_ms := (v_plan #>> '{0,Execution Time}')::numeric;
    v_pref_buf := coalesce((v_plan #>> '{0,Plan,Shared Hit Blocks}')::numeric, 0) + coalesce((v_plan #>> '{0,Plan,Shared Read Blocks}')::numeric, 0);

    EXECUTE format('SELECT quantity$ FROM balance(NULL::rrw_stock, ROW(''2025-05-01 12:00:00''::timestamp, %L::uuid, true)::sys_register_boundary, TRUE::%I)', v_d2, v_disc_rrw_bnd) INTO STRICT v_qty_cmp;
    EXECUTE format('EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) SELECT * FROM balance(NULL::rrw_stock, ROW(''2025-05-01 12:00:00''::timestamp, %L::uuid, true)::sys_register_boundary, TRUE::%I)', v_d2, v_disc_rrw_bnd) INTO v_plan;
    v_cmp_ms := (v_plan #>> '{0,Execution Time}')::numeric;
    v_cmp_buf := coalesce((v_plan #>> '{0,Plan,Shared Hit Blocks}')::numeric, 0) + coalesce((v_plan #>> '{0,Plan,Shared Read Blocks}')::numeric, 0);
    SELECT coalesce(sum((n->>'Actual Loops')::numeric), 0), coalesce(sum((n->>'Actual Rows')::numeric), 0) INTO v_bal_loops, v_bal_rows
      FROM jsonb_path_query(v_plan, 'strict $.** ? (@."Relation Name" == "rrw_stock$balance" && @."Actual Loops" > 0)') nodes(n);
    SELECT string_agg(n->>'Index Cond', ' | '), coalesce(sum((n->>'Actual Rows')::numeric), -1)
      INTO v_idx_cond, v_mov_rows
      FROM jsonb_path_query(v_plan, 'strict $.** ? (@."Index Name" == "ri_09ec_period_rec" && @."Actual Loops" > 0)') nodes(n);
    SELECT coalesce(sum((n->>'Rows Removed by Filter')::numeric), 0) INTO v_rem_filter
      FROM jsonb_path_query(v_plan, 'strict $.** ? (@."Relation Name" == "rrw_stock" && @."Actual Loops" > 0)') nodes(n);
    ASSERT v_qty_cmp = 4501 AND v_bal_loops = 1 AND v_bal_rows = 1 AND v_mov_rows = 300 AND v_rem_filter = 0 AND v_idx_cond LIKE '%> ROW(%',
        format('W2R-26 Incl compiled failed (qty=%s bal=%s/%s mov=%s rem=%s buf=%s cond=%s)',
               v_qty_cmp, v_bal_rows, v_bal_loops, v_mov_rows, v_rem_filter, v_cmp_buf, v_idx_cond);

    EXECUTE format('SELECT (record_value).quantity$ FROM (%s) r', v_rel_exec) INTO STRICT v_qty_rel;
    EXECUTE 'EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ' || v_rel_exec INTO v_plan;
    v_rel_ms := (v_plan #>> '{0,Execution Time}')::numeric;
    v_rel_buf := coalesce((v_plan #>> '{0,Plan,Shared Hit Blocks}')::numeric, 0) + coalesce((v_plan #>> '{0,Plan,Shared Read Blocks}')::numeric, 0);
    SELECT coalesce(sum((n->>'Actual Loops')::numeric), 0), coalesce(sum((n->>'Actual Rows')::numeric), 0) INTO v_bal_loops, v_rel_bal_rows
      FROM jsonb_path_query(v_plan, 'strict $.** ? (@."Relation Name" == "rrw_stock$balance" && @."Actual Loops" > 0)') nodes(n);
    SELECT string_agg(n->>'Index Cond', ' | '), coalesce(sum((n->>'Actual Rows')::numeric), -1)
      INTO v_rel_idx_cond, v_rel_mov_rows
      FROM jsonb_path_query(v_plan, 'strict $.** ? (@."Index Name" == "ri_09ec_period_rec" && @."Actual Loops" > 0)') nodes(n);
    SELECT coalesce(sum((n->>'Rows Removed by Filter')::numeric), 0) INTO v_rel_rem_filter
      FROM jsonb_path_query(v_plan, 'strict $.** ? (@."Relation Name" == "rrw_stock" && @."Actual Loops" > 0)') nodes(n);
    ASSERT v_qty_rel = 4501 AND v_bal_loops = 1 AND v_rel_bal_rows = 1 AND v_rel_mov_rows = 300 AND v_rel_rem_filter = 0 AND v_rel_idx_cond LIKE '%> ROW(%' AND v_pref_buf <= 350 AND v_rel_buf - pg_temp.balance_selector_buffers(v_plan) <= 30,
        format('W2R-26 Incl relational failed (qty=%s bal=%s/%s mov=%s rem=%s pref_buf=%s rel_buf=%s cond=%s)',
               v_qty_rel, v_rel_bal_rows, v_bal_loops, v_rel_mov_rows, v_rel_rem_filter, v_pref_buf, v_rel_buf, v_rel_idx_cond);

    EXECUTE format(
        $q$
        WITH rel AS (SELECT (record_value).warehouse$, (record_value).quantity$ FROM (%s) r),
             cmp AS (SELECT warehouse$, quantity$ FROM balance(NULL::rrw_stock, ROW('2025-05-01 12:00:00'::timestamp, %L::uuid, true)::sys_register_boundary, TRUE::%I)),
             raw AS (
                 SELECT warehouse$, sum(CASE WHEN is_debit$ THEN quantity$::numeric ELSE -(quantity$::numeric) END)::sys_integer AS quantity$
                   FROM rrw_stock WHERE active$ AND (period$, recorder$) <= (timestamp '2025-05-01 12:00:00', %L::"rrw_document$_ref")
                  GROUP BY warehouse$
                 HAVING sum(CASE WHEN is_debit$ THEN quantity$::numeric ELSE -(quantity$::numeric) END) <> 0
             )
        SELECT (SELECT count(*) FROM (TABLE rel EXCEPT ALL TABLE raw) a)
             + (SELECT count(*) FROM (TABLE raw EXCEPT ALL TABLE rel) b)
             + (SELECT count(*) FROM (TABLE cmp EXCEPT ALL TABLE raw) c)
             + (SELECT count(*) FROM (TABLE raw EXCEPT ALL TABLE cmp) d)
        $q$,
        v_rel_exec, v_d2, v_disc_rrw_bnd, v_d2
    ) INTO v_diff;
    ASSERT v_diff = 0, format('W2R-26 Incl EXCEPT ALL mismatch: %s', v_diff);
    RAISE NOTICE 'W2R-26 UUIDv7-gap Incl (qty=4501): use_tail(% ms, % buf), compiled(bal=%, mov=%, % ms, % buf), relational(bal=%, mov=%, % ms, % buf), EXCEPT ALL=0/0',
        v_pref_ms, v_pref_buf, v_bal_rows, v_mov_rows, v_cmp_ms, v_cmp_buf,
        v_rel_bal_rows, v_rel_mov_rows, v_rel_ms, v_rel_buf;
    RESET ROLE;

    -- 7g-2. Boundary(doc_4500, Excluding) + DocumentPosition(doc_4500) -> qty=4,500, tail=301 mov + 1 total
    SELECT out_sql, out_bindings INTO STRICT v_rel_sql, v_rel_bind
      FROM a_register_balance_relational_plan(v_rrw_bal_id, timestamp '2025-05-01 12:00:00', v_d2, false, '{}'::jsonb, NULL::text);
    v_rel_exec := replace(v_rel_sql, '$2', quote_literal(v_rel_bind::text) || '::jsonb');
    SET LOCAL ROLE r1_runtime;
    v_pref := (a_register_balance_period(v_rrw_oid, v_rrw_bal_oid, timestamp '2025-05-01 12:00:00', v_d2, false)).use_tail;
    ASSERT v_pref IS TRUE, format('W2R-26 Excl expected use_tail=true, got %s', v_pref);
    EXECUTE 'EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) SELECT a_register_balance_period($1, $2, timestamp ''2025-05-01 12:00:00'', $3, false)'
      INTO v_plan USING v_rrw_oid, v_rrw_bal_oid, v_d2;
    v_pref_ms := (v_plan #>> '{0,Execution Time}')::numeric;
    v_pref_buf := coalesce((v_plan #>> '{0,Plan,Shared Hit Blocks}')::numeric, 0) + coalesce((v_plan #>> '{0,Plan,Shared Read Blocks}')::numeric, 0);

    EXECUTE format('SELECT quantity$ FROM balance(NULL::rrw_stock, ROW(''2025-05-01 12:00:00''::timestamp, %L::uuid, false)::sys_register_boundary, TRUE::%I)', v_d2, v_disc_rrw_bnd) INTO STRICT v_qty_cmp;
    EXECUTE format('EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) SELECT * FROM balance(NULL::rrw_stock, ROW(''2025-05-01 12:00:00''::timestamp, %L::uuid, false)::sys_register_boundary, TRUE::%I)', v_d2, v_disc_rrw_bnd) INTO v_plan;
    v_cmp_ms := (v_plan #>> '{0,Execution Time}')::numeric;
    v_cmp_buf := coalesce((v_plan #>> '{0,Plan,Shared Hit Blocks}')::numeric, 0) + coalesce((v_plan #>> '{0,Plan,Shared Read Blocks}')::numeric, 0);
    SELECT coalesce(sum((n->>'Actual Loops')::numeric), 0), coalesce(sum((n->>'Actual Rows')::numeric), 0) INTO v_bal_loops, v_bal_rows
      FROM jsonb_path_query(v_plan, 'strict $.** ? (@."Relation Name" == "rrw_stock$balance" && @."Actual Loops" > 0)') nodes(n);
    SELECT string_agg(n->>'Index Cond', ' | '), coalesce(sum((n->>'Actual Rows')::numeric), -1)
      INTO v_idx_cond, v_mov_rows
      FROM jsonb_path_query(v_plan, 'strict $.** ? (@."Index Name" == "ri_09ec_period_rec" && @."Actual Loops" > 0)') nodes(n);
    SELECT coalesce(sum((n->>'Rows Removed by Filter')::numeric), 0) INTO v_rem_filter
      FROM jsonb_path_query(v_plan, 'strict $.** ? (@."Relation Name" == "rrw_stock" && @."Actual Loops" > 0)') nodes(n);
    ASSERT v_qty_cmp = 4500 AND v_bal_loops = 1 AND v_bal_rows = 1 AND v_mov_rows = 301 AND v_rem_filter = 0 AND v_idx_cond LIKE '%>= ROW(%',
        format('W2R-26 Excl compiled failed (qty=%s bal=%s/%s mov=%s rem=%s buf=%s cond=%s)',
               v_qty_cmp, v_bal_rows, v_bal_loops, v_mov_rows, v_rem_filter, v_cmp_buf, v_idx_cond);

    EXECUTE format('SELECT (record_value).quantity$ FROM (%s) r', v_rel_exec) INTO STRICT v_qty_rel;
    EXECUTE 'EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ' || v_rel_exec INTO v_plan;
    v_rel_ms := (v_plan #>> '{0,Execution Time}')::numeric;
    v_rel_buf := coalesce((v_plan #>> '{0,Plan,Shared Hit Blocks}')::numeric, 0) + coalesce((v_plan #>> '{0,Plan,Shared Read Blocks}')::numeric, 0);
    SELECT coalesce(sum((n->>'Actual Loops')::numeric), 0), coalesce(sum((n->>'Actual Rows')::numeric), 0) INTO v_bal_loops, v_rel_bal_rows
      FROM jsonb_path_query(v_plan, 'strict $.** ? (@."Relation Name" == "rrw_stock$balance" && @."Actual Loops" > 0)') nodes(n);
    SELECT string_agg(n->>'Index Cond', ' | '), coalesce(sum((n->>'Actual Rows')::numeric), -1)
      INTO v_rel_idx_cond, v_rel_mov_rows
      FROM jsonb_path_query(v_plan, 'strict $.** ? (@."Index Name" == "ri_09ec_period_rec" && @."Actual Loops" > 0)') nodes(n);
    SELECT coalesce(sum((n->>'Rows Removed by Filter')::numeric), 0) INTO v_rel_rem_filter
      FROM jsonb_path_query(v_plan, 'strict $.** ? (@."Relation Name" == "rrw_stock" && @."Actual Loops" > 0)') nodes(n);
    ASSERT v_qty_rel = 4500 AND v_bal_loops = 1 AND v_rel_bal_rows = 1 AND v_rel_mov_rows = 301 AND v_rel_rem_filter = 0 AND v_rel_idx_cond LIKE '%>= ROW(%' AND v_pref_buf <= 350 AND v_rel_buf - pg_temp.balance_selector_buffers(v_plan) <= 30,
        format('W2R-26 Excl relational failed (qty=%s bal=%s/%s mov=%s rem=%s pref_buf=%s rel_buf=%s cond=%s)',
               v_qty_rel, v_rel_bal_rows, v_bal_loops, v_rel_mov_rows, v_rel_rem_filter, v_pref_buf, v_rel_buf, v_rel_idx_cond);

    -- DocumentPosition(doc_4500) via compiled Balance -> qty=4,500, tail=301 mov + 1 total
    EXECUTE format('SELECT quantity$ FROM balance(NULL::rrw_stock, ROW(''2025-05-01 12:00:00''::timestamp, %L::uuid)::sys_register_document_position, TRUE::%I)', v_d2, v_disc_rrw_pos) INTO STRICT v_qty_cmp;
    ASSERT v_qty_cmp = 4500, format('W2R-26 DocumentPosition expected qty=4500, got %s', v_qty_cmp);

    EXECUTE format(
        $q$
        WITH rel AS (SELECT (record_value).warehouse$, (record_value).quantity$ FROM (%s) r),
             cmp AS (SELECT warehouse$, quantity$ FROM balance(NULL::rrw_stock, ROW('2025-05-01 12:00:00'::timestamp, %L::uuid, false)::sys_register_boundary, TRUE::%I)),
             pos AS (SELECT warehouse$, quantity$ FROM balance(NULL::rrw_stock, ROW('2025-05-01 12:00:00'::timestamp, %L::uuid)::sys_register_document_position, TRUE::%I)),
             raw AS (
                 SELECT warehouse$, sum(CASE WHEN is_debit$ THEN quantity$::numeric ELSE -(quantity$::numeric) END)::sys_integer AS quantity$
                   FROM rrw_stock WHERE active$ AND (period$, recorder$) < (timestamp '2025-05-01 12:00:00', %L::"rrw_document$_ref")
                  GROUP BY warehouse$
                 HAVING sum(CASE WHEN is_debit$ THEN quantity$::numeric ELSE -(quantity$::numeric) END) <> 0
             )
        SELECT (SELECT count(*) FROM (TABLE rel EXCEPT ALL TABLE raw) a)
             + (SELECT count(*) FROM (TABLE raw EXCEPT ALL TABLE rel) b)
             + (SELECT count(*) FROM (TABLE cmp EXCEPT ALL TABLE raw) c)
             + (SELECT count(*) FROM (TABLE raw EXCEPT ALL TABLE cmp) d)
             + (SELECT count(*) FROM (TABLE pos EXCEPT ALL TABLE raw) e)
             + (SELECT count(*) FROM (TABLE raw EXCEPT ALL TABLE pos) f)
        $q$,
        v_rel_exec, v_d2, v_disc_rrw_bnd, v_d2, v_disc_rrw_pos, v_d2
    ) INTO v_diff;
    ASSERT v_diff = 0, format('W2R-26 Excl/DocumentPosition EXCEPT ALL mismatch: %s', v_diff);
    RAISE NOTICE 'W2R-26 UUIDv7-gap Excl+DocPos (qty=4500): use_tail(% ms, % buf), compiled(bal=%, mov=%, % ms, % buf), relational(bal=%, mov=%, % ms, % buf), DocPos=4500, EXCEPT ALL=0/0',
        v_pref_ms, v_pref_buf, v_bal_rows, v_mov_rows, v_cmp_ms, v_cmp_buf,
        v_rel_bal_rows, v_rel_mov_rows, v_rel_ms, v_rel_buf;
    RESET ROLE;
    RESET track_functions;
END $w2r_14_15_16$;

ROLLBACK TO original_register_fixture;
\ir check-b1p1-15.sql
ROLLBACK;
