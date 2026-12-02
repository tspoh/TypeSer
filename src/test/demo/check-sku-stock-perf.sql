-- Regression checks for PostgreSQL slice_last/slice_first inlining and Dynamic View window optimizations on demo_typeser.
-- All temporary mutations and helper objects roll back at transaction end.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL search_path = demo_typeser, pg_temp;
SET LOCAL plpgsql.check_asserts = on;
SET LOCAL client_min_messages = notice;

-- 1. slice_last / slice_first inlining and correctness (md_info_register,
--    md_independent_info_register, dated `at`, and ADD/DROP COLUMN attisdropped).
DO $slice_checks$
DECLARE
    ctx a_ctx;
    res a_result;
    fn record;
    plan jsonb;
    north uuid := (SELECT ref$ FROM demo_warehouse WHERE predefined_name$ = 'north$');
    carton uuid := (SELECT ref$ FROM demo_sku WHERE predefined_name$ = 'carton$');
    min_kind uuid := (SELECT ref$ FROM demo_stock_kind WHERE predefined_name$ = 'minimum$');
    day1 timestamp := timestamp '2097-06-11 15:30:00';
    day2 timestamp := timestamp '2097-06-12 15:30:00';
    doc demo_stock_document;
    line demo_stock_line;
    reply jsonb;
    val_num numeric;
    shape regtype;
    diff_count integer;
    cols_sql text;
    actual_pair record;
    mismatch_col text;
BEGIN
    SELECT id INTO STRICT ctx.current_user_ref FROM a_auth_user WHERE dba AND email = '1@localhost';
    ctx.real_user_ref := ctx.current_user_ref;
    ctx.site := a_runtime_site_ref(2::smallint);
    ctx.request_mode := 'corp';
    CALL a_set_user_context(ctx);

    -- 1a. No published slice_last/slice_first uses jsonb_populate_record or leftover marker.
    FOR fn IN
        SELECT p.oid::regprocedure AS sig, pg_get_functiondef(p.oid) AS def
          FROM pg_proc p
          JOIN pg_namespace n ON n.oid = p.pronamespace
         WHERE n.nspname = current_schema()
           AND p.proname IN ('slice_last', 'slice_first')
    LOOP
        IF fn.def ~* 'jsonb_populate_record|to_jsonb|/\*slice_columns\*/' THEN
            RAISE EXCEPTION 'Published slice function % still contains JSON conversion or unresolved marker', fn.sig;
        END IF;
    END LOOP;

    -- 1b. md_info_register (demo_sku_minimum) slice_last matches raw DISTINCT ON movements.
    SELECT p.proargtypes[2]::regtype INTO STRICT shape
      FROM pg_proc p
     WHERE p.pronamespace = current_schema()::regnamespace
       AND p.proname = 'slice_last'
       AND p.pronargs = 3
       AND p.proargtypes[0] = 'demo_sku_minimum'::regtype
       AND p.proargtypes[1] = '"demo_warehouse$_ref"'::regtype;

    EXECUTE format($q$
        WITH fast AS (
            SELECT sku$, minimum$, period$, recorder$, rn$, active$
              FROM slice_last(NULL::demo_sku_minimum, $1::"demo_warehouse$_ref", TRUE::%s)
        ), exact AS (
            SELECT DISTINCT ON (warehouse$, sku$)
                   sku$, minimum$, period$, recorder$, rn$, active$
              FROM demo_sku_minimum
             WHERE active$ AND warehouse$ = $1
             ORDER BY warehouse$, sku$, period$ DESC, recorder$ DESC, rn$ DESC
        )
        SELECT count(*) FROM (
            (SELECT * FROM fast EXCEPT SELECT * FROM exact)
            UNION ALL
            (SELECT * FROM exact EXCEPT SELECT * FROM fast)
        ) d
    $q$, shape) INTO STRICT diff_count USING north;
    ASSERT diff_count = 0, format('demo_sku_minimum slice_last diverged from movements by %s rows', diff_count);

    -- 1.3. md_independent_info_register (demo_feat_tariff) slice_last and slice_first match movements.
    WITH fast AS (
        SELECT period$, warehouse$, rate$ FROM slice_last(NULL::demo_feat_tariff)
    ), exact AS (
        SELECT DISTINCT ON (warehouse$) period$, warehouse$, rate$
          FROM demo_feat_tariff ORDER BY warehouse$, period$ DESC
    )
    SELECT count(*) INTO STRICT diff_count FROM (
        (SELECT * FROM fast EXCEPT SELECT * FROM exact)
        UNION ALL
        (SELECT * FROM exact EXCEPT SELECT * FROM fast)
    ) d;
    ASSERT diff_count = 0, 'demo_feat_tariff slice_last diverged from movements';

    WITH fast AS (
        SELECT period$, warehouse$, rate$ FROM slice_first(NULL::demo_feat_tariff)
    ), exact AS (
        SELECT DISTINCT ON (warehouse$) period$, warehouse$, rate$
          FROM demo_feat_tariff ORDER BY warehouse$, period$ ASC
    )
    SELECT count(*) INTO STRICT diff_count FROM (
        (SELECT * FROM fast EXCEPT SELECT * FROM exact)
        UNION ALL
        (SELECT * FROM exact EXCEPT SELECT * FROM fast)
    ) d;
    ASSERT diff_count = 0, 'demo_feat_tariff slice_first diverged from movements';

    -- 1d. Dated `at` slice_last (flat projection) verified on two future dates with different
    --     values for both demo_feat_tariff (md_independent_info_register) and demo_sku_minimum
    --     (md_info_register): historical `at = day1` reads only the base movement table and
    --     returns the earlier value; unbounded `at IS NULL` reads only `$slice_last` and returns
    --     the latest value; both inline with zero Function Scan under r1_runtime.
    res := NULL; res.failed := false; reply := NULL;
    CALL a_call_json_info_register(ctx, res, '10da4', 'write', jsonb_build_array(
        jsonb_build_object('-13', '2097-06-11T00:00:00', '1', north::text, '2', 11),
        jsonb_build_object('-13', '2097-06-12T00:00:00', '1', north::text, '2', 22)
    ), '{}'::jsonb, reply);
    ASSERT NOT res.failed, format('Failed to write demo_feat_tariff test rows: %s', res.msg);

    doc := NULL; doc.kind$ := min_kind; doc.date$ := day1; doc.warehouse$ := north;
    doc.posted$ := true; doc.is_deleted$ := false;
    line.sku$ := carton; line.quantity$ := 7.5; doc.lines$ := ARRAY[line];
    res := NULL; res.failed := false;
    CALL a_call_save_obj(ctx, res, doc);
    ASSERT NOT res.failed, format('Failed to post day1 minimum document: %s', res.msg);

    doc := NULL; doc.kind$ := min_kind; doc.date$ := day2; doc.warehouse$ := north;
    doc.posted$ := true; doc.is_deleted$ := false;
    line.sku$ := carton; line.quantity$ := 12; doc.lines$ := ARRAY[line];
    res := NULL; res.failed := false;
    CALL a_call_save_obj(ctx, res, doc);
    ASSERT NOT res.failed, format('Failed to post day2 minimum document: %s', res.msg);

    CREATE OR REPLACE FUNCTION pg_temp.test_dated_tariff_slice_last(
        register_type demo_feat_tariff, at sys_timestamp
    ) RETURNS SETOF demo_feat_tariff LANGUAGE sql STABLE SECURITY INVOKER BEGIN ATOMIC
        WITH slice_source AS MATERIALIZED (
            SELECT (at IS NOT DISTINCT FROM NULL)
                   AND a_register_balance_totals_eligible('demo_feat_tariff'::regclass, '"demo_feat_tariff$slice_last"'::regclass) AS use_totals
        )
        SELECT source."period$", source."warehouse$", source."rate$"
          FROM "demo_feat_tariff$slice_last" AS source
         WHERE (SELECT use_totals FROM slice_source)
        UNION ALL
        SELECT movement.* FROM (
            SELECT DISTINCT ON (source."warehouse$") source.*
              FROM demo_feat_tariff AS source
             WHERE (at IS NULL OR source."period$" <= at)
             ORDER BY source."warehouse$", source."period$" DESC
        ) AS movement
         WHERE NOT (SELECT use_totals FROM slice_source);
    END;

    CREATE OR REPLACE FUNCTION pg_temp.test_dated_minimum_slice_last(
        register_type demo_sku_minimum, at sys_timestamp, a0 "demo_warehouse$_ref"
    ) RETURNS SETOF demo_sku_minimum LANGUAGE sql STABLE SECURITY INVOKER BEGIN ATOMIC
        WITH slice_source AS MATERIALIZED (
            SELECT (at IS NOT DISTINCT FROM NULL)
                   AND a_register_balance_totals_eligible('demo_sku_minimum'::regclass, '"demo_sku_minimum$slice_last"'::regclass) AS use_totals
        )
        SELECT source."rn$", source."period$", source."recorder$", TRUE::sys_bool AS "active$",
               source."warehouse$", source."sku$", source."minimum$"
          FROM "demo_sku_minimum$slice_last" AS source
         WHERE (SELECT use_totals FROM slice_source)
           AND source."warehouse$" = a0
        UNION ALL
        SELECT movement.* FROM (
            SELECT DISTINCT ON (source."warehouse$", source."sku$") source.*
              FROM demo_sku_minimum AS source
             WHERE source."active$"
               AND source."warehouse$" = a0
               AND (at IS NULL OR source."period$" <= at)
             ORDER BY source."warehouse$", source."sku$", source."period$" DESC, source."recorder$" DESC, source."rn$" DESC
        ) AS movement
         WHERE NOT (SELECT use_totals FROM slice_source);
    END;

    GRANT EXECUTE ON FUNCTION pg_temp.test_dated_tariff_slice_last(demo_feat_tariff, sys_timestamp) TO r1_runtime;
    GRANT EXECUTE ON FUNCTION pg_temp.test_dated_minimum_slice_last(demo_sku_minimum, sys_timestamp, "demo_warehouse$_ref") TO r1_runtime;

    SET LOCAL ROLE r1_runtime;
    -- demo_feat_tariff at day1 -> 11, base scanned, $slice_last not scanned, no Function Scan
    SELECT rate$ INTO STRICT val_num
      FROM pg_temp.test_dated_tariff_slice_last(NULL::demo_feat_tariff, day1::sys_timestamp)
     WHERE warehouse$ = north;
    ASSERT val_num = 11, format('Expected historical tariff 11 on day1, got %s', val_num);
    EXPLAIN (ANALYZE, TIMING OFF, FORMAT JSON)
        SELECT * FROM pg_temp.test_dated_tariff_slice_last(NULL::demo_feat_tariff, day1::sys_timestamp)
         WHERE warehouse$ = north INTO plan;
    ASSERT NOT EXISTS (
        SELECT 1 FROM jsonb_path_query(plan, 'strict $.** ? (@."Node Type" == "Function Scan")') n
         WHERE (n ->> 'Actual Loops')::numeric > 0
    ) AND EXISTS (
        SELECT 1 FROM jsonb_path_query(plan, 'strict $.** ? (@."Relation Name" == "demo_feat_tariff")') n
         WHERE (n ->> 'Actual Loops')::numeric >= 1
    ) AND NOT EXISTS (
        SELECT 1 FROM jsonb_path_query(plan, 'strict $.** ? (@."Relation Name" == "demo_feat_tariff$slice_last")') n
         WHERE (n ->> 'Actual Loops')::numeric > 0
    ), 'Historical dated tariff slice_last must read only base table and inline';

    -- demo_feat_tariff at NULL -> 22, $slice_last scanned, base not scanned, no Function Scan
    SELECT rate$ INTO STRICT val_num
      FROM pg_temp.test_dated_tariff_slice_last(NULL::demo_feat_tariff, NULL::sys_timestamp)
     WHERE warehouse$ = north;
    ASSERT val_num = 22, format('Expected current tariff 22 at NULL, got %s', val_num);
    EXPLAIN (ANALYZE, TIMING OFF, FORMAT JSON)
        SELECT * FROM pg_temp.test_dated_tariff_slice_last(NULL::demo_feat_tariff, NULL::sys_timestamp)
         WHERE warehouse$ = north INTO plan;
    ASSERT NOT EXISTS (
        SELECT 1 FROM jsonb_path_query(plan, 'strict $.** ? (@."Node Type" == "Function Scan")') n
         WHERE (n ->> 'Actual Loops')::numeric > 0
    ) AND EXISTS (
        SELECT 1 FROM jsonb_path_query(plan, 'strict $.** ? (@."Relation Name" == "demo_feat_tariff$slice_last")') n
         WHERE (n ->> 'Actual Loops')::numeric = 1
    ) AND NOT EXISTS (
        SELECT 1 FROM jsonb_path_query(plan, 'strict $.** ? (@."Relation Name" == "demo_feat_tariff")') n
         WHERE (n ->> 'Actual Loops')::numeric > 0
    ), 'Unbounded dated tariff slice_last must read only $slice_last and inline';

    -- demo_sku_minimum at day1 -> 7.5, base scanned, $slice_last not scanned, no Function Scan
    SELECT minimum$ INTO STRICT val_num
      FROM pg_temp.test_dated_minimum_slice_last(NULL::demo_sku_minimum, day1::sys_timestamp, north)
     WHERE sku$ = carton;
    ASSERT val_num = 7.5, format('Expected historical minimum 7.5 on day1, got %s', val_num);
    EXPLAIN (ANALYZE, TIMING OFF, FORMAT JSON)
        SELECT * FROM pg_temp.test_dated_minimum_slice_last(NULL::demo_sku_minimum, day1::sys_timestamp, north)
         WHERE sku$ = carton INTO plan;
    ASSERT NOT EXISTS (
        SELECT 1 FROM jsonb_path_query(plan, 'strict $.** ? (@."Node Type" == "Function Scan")') n
         WHERE (n ->> 'Actual Loops')::numeric > 0
    ) AND EXISTS (
        SELECT 1 FROM jsonb_path_query(plan, 'strict $.** ? (@."Relation Name" == "demo_sku_minimum")') n
         WHERE (n ->> 'Actual Loops')::numeric >= 1
    ) AND NOT EXISTS (
        SELECT 1 FROM jsonb_path_query(plan, 'strict $.** ? (@."Relation Name" == "demo_sku_minimum$slice_last")') n
         WHERE (n ->> 'Actual Loops')::numeric > 0
    ), 'Historical dated minimum slice_last must read only base table and inline';

    -- demo_sku_minimum at NULL -> 12, $slice_last scanned, base not scanned, no Function Scan
    SELECT minimum$ INTO STRICT val_num
      FROM pg_temp.test_dated_minimum_slice_last(NULL::demo_sku_minimum, NULL::sys_timestamp, north)
     WHERE sku$ = carton;
    ASSERT val_num = 12, format('Expected current minimum 12 at NULL, got %s', val_num);
    EXPLAIN (ANALYZE, TIMING OFF, FORMAT JSON)
        SELECT * FROM pg_temp.test_dated_minimum_slice_last(NULL::demo_sku_minimum, NULL::sys_timestamp, north)
         WHERE sku$ = carton INTO plan;
    ASSERT NOT EXISTS (
        SELECT 1 FROM jsonb_path_query(plan, 'strict $.** ? (@."Node Type" == "Function Scan")') n
         WHERE (n ->> 'Actual Loops')::numeric > 0
    ) AND EXISTS (
        SELECT 1 FROM jsonb_path_query(plan, 'strict $.** ? (@."Relation Name" == "demo_sku_minimum$slice_last")') n
         WHERE (n ->> 'Actual Loops')::numeric = 1
    ) AND NOT EXISTS (
        SELECT 1 FROM jsonb_path_query(plan, 'strict $.** ? (@."Relation Name" == "demo_sku_minimum")') n
         WHERE (n ->> 'Actual Loops')::numeric > 0
    ), 'Unbounded dated minimum slice_last must read only $slice_last and inline';
    RESET ROLE;

    -- 1e. Table after ALTER TABLE ADD/DROP COLUMN (attisdropped = true) and mismatched physical
    --     creation order between register table and $slice_last table (same-typed columns a_val, b_val).
    CREATE TEMP TABLE tmp_reg (
        period$ timestamp NOT NULL,
        obsolete$ text,
        dim$ text NOT NULL,
        a_val$ text NOT NULL
    );
    ALTER TABLE tmp_reg DROP COLUMN obsolete$;
    ALTER TABLE tmp_reg ADD COLUMN b_val$ text NOT NULL DEFAULT '';
    CREATE TEMP TABLE tmp_reg_slice (
        b_val$ text NOT NULL,
        dim$ text NOT NULL,
        a_val$ text NOT NULL,
        period$ timestamp NOT NULL
    );
    INSERT INTO tmp_reg (period$, dim$, a_val$, b_val$)
    VALUES (timestamp '2026-01-01', 'k1', 'ALPHA', 'BETA'),
           (timestamp '2026-02-01', 'k1', 'ALPHA2', 'BETA2');
    INSERT INTO tmp_reg_slice (b_val$, dim$, a_val$, period$)
    VALUES ('BETA2', 'k1', 'ALPHA2', timestamp '2026-02-01');

    -- Build projection via pg_attribute ORDER BY attnum WHERE NOT attisdropped (same invariant as 1600-mode-dba.sql).
    SELECT string_agg(format('source.%I', a.attname), ', ' ORDER BY a.attnum)
      INTO STRICT cols_sql
      FROM pg_attribute a
     WHERE a.attrelid = 'pg_temp.tmp_reg'::regclass
       AND a.attnum > 0
       AND NOT a.attisdropped;

    EXECUTE format($fn$
        CREATE OR REPLACE FUNCTION pg_temp.tmp_reg_slice_last(register_type pg_temp.tmp_reg, use_fast boolean)
        RETURNS SETOF pg_temp.tmp_reg LANGUAGE sql STABLE SECURITY INVOKER BEGIN ATOMIC
            SELECT %s FROM pg_temp.tmp_reg_slice AS source WHERE use_fast
            UNION ALL
            SELECT movement.* FROM (
                SELECT DISTINCT ON (source."dim$") source.*
                  FROM pg_temp.tmp_reg AS source
                 ORDER BY source."dim$", source."period$" DESC
            ) AS movement WHERE NOT use_fast;
        END;
    $fn$, cols_sql);

    SELECT a_val$, b_val$ INTO STRICT actual_pair
      FROM pg_temp.tmp_reg_slice_last(NULL::pg_temp.tmp_reg, true) WHERE dim$ = 'k1';
    ASSERT actual_pair.a_val$ = 'ALPHA2' AND actual_pair.b_val$ = 'BETA2',
        format('Dropped-column physical order mismatch: got (%s, %s)', actual_pair.a_val$, actual_pair.b_val$);

    EXPLAIN (ANALYZE, TIMING OFF, FORMAT JSON)
        SELECT * FROM pg_temp.tmp_reg_slice_last(NULL::pg_temp.tmp_reg, true) WHERE dim$ = 'k1'
        INTO plan;
    ASSERT NOT EXISTS (
        SELECT 1 FROM jsonb_path_query(plan, 'strict $.** ? (@."Node Type" == "Function Scan")') n
         WHERE (n ->> 'Actual Loops')::numeric > 0
    ), 'Dropped-column flat slice_last must inline without Function Scan';

    -- 1e-bis. md_info_register-style table with active$ synthesis, attisdropped = true,
    --         reordered slice storage columns (without active$), and type-mismatch detection.
    CREATE TEMP TABLE tmp_rec_reg (
        rn$ sys_integer NOT NULL,
        obsolete$ text,
        period$ sys_timestamp NOT NULL,
        recorder$ uuid NOT NULL,
        active$ sys_bool NOT NULL,
        dim$ text NOT NULL,
        a_val$ text NOT NULL
    );
    ALTER TABLE tmp_rec_reg DROP COLUMN obsolete$;
    ALTER TABLE tmp_rec_reg ADD COLUMN b_val$ text NOT NULL DEFAULT '';

    CREATE TEMP TABLE tmp_rec_slice (
        b_val$ text NOT NULL,
        dim$ text NOT NULL,
        a_val$ text NOT NULL,
        recorder$ uuid NOT NULL,
        period$ sys_timestamp NOT NULL,
        rn$ sys_integer NOT NULL
    );
    CREATE TEMP TABLE tmp_rec_slice_bad (
        b_val$ integer NOT NULL,
        dim$ text NOT NULL,
        a_val$ text NOT NULL,
        recorder$ uuid NOT NULL,
        period$ sys_timestamp NOT NULL,
        rn$ sys_integer NOT NULL
    );
    INSERT INTO tmp_rec_reg (rn$, period$, recorder$, active$, dim$, a_val$, b_val$)
    VALUES (1, timestamp '2026-02-01', '00000000-0000-0000-0000-000000000001'::uuid, true, 'k1', 'ALPHA2', 'BETA2');
    INSERT INTO tmp_rec_slice (b_val$, dim$, a_val$, recorder$, period$, rn$)
    VALUES ('BETA2', 'k1', 'ALPHA2', '00000000-0000-0000-0000-000000000001'::uuid, timestamp '2026-02-01', 1);

    -- Verify the exact 1600-mode-dba.sql column/type guard accepts tmp_rec_slice and rejects tmp_rec_slice_bad.
    SELECT src_att.attname::text
      INTO mismatch_col
      FROM pg_attribute src_att
      LEFT JOIN pg_attribute stg_att
        ON stg_att.attrelid = 'pg_temp.tmp_rec_slice'::regclass
       AND stg_att.attname = src_att.attname
       AND stg_att.attnum > 0
       AND NOT stg_att.attisdropped
     WHERE src_att.attrelid = 'pg_temp.tmp_rec_reg'::regclass
       AND src_att.attnum > 0
       AND NOT src_att.attisdropped
       AND src_att.attname <> 'active$'
       AND (stg_att.attnum IS NULL
            OR stg_att.atttypid IS DISTINCT FROM src_att.atttypid
            OR stg_att.atttypmod IS DISTINCT FROM src_att.atttypmod)
     ORDER BY src_att.attnum
     LIMIT 1;
    ASSERT mismatch_col IS NULL, format('Valid reordered md_info_register slice failed guard on %s', mismatch_col);

    SELECT src_att.attname::text
      INTO mismatch_col
      FROM pg_attribute src_att
      LEFT JOIN pg_attribute stg_att
        ON stg_att.attrelid = 'pg_temp.tmp_rec_slice_bad'::regclass
       AND stg_att.attname = src_att.attname
       AND stg_att.attnum > 0
       AND NOT stg_att.attisdropped
     WHERE src_att.attrelid = 'pg_temp.tmp_rec_reg'::regclass
       AND src_att.attnum > 0
       AND NOT src_att.attisdropped
       AND src_att.attname <> 'active$'
       AND (stg_att.attnum IS NULL
            OR stg_att.atttypid IS DISTINCT FROM src_att.atttypid
            OR stg_att.atttypmod IS DISTINCT FROM src_att.atttypmod)
     ORDER BY src_att.attnum
     LIMIT 1;
    ASSERT mismatch_col = 'b_val$', format('Type-mismatched slice must be rejected on b_val$, got %s', mismatch_col);

    SELECT string_agg(
        CASE
            WHEN a.attname = 'active$' THEN format('TRUE::%s AS %I', format_type(a.atttypid, a.atttypmod), a.attname)
            ELSE format('source.%I', a.attname)
        END,
        ', ' ORDER BY a.attnum
    )
      INTO STRICT cols_sql
      FROM pg_attribute a
     WHERE a.attrelid = 'pg_temp.tmp_rec_reg'::regclass
       AND a.attnum > 0
       AND NOT a.attisdropped;

    EXECUTE format($fn$
        CREATE OR REPLACE FUNCTION pg_temp.tmp_rec_slice_last(register_type pg_temp.tmp_rec_reg, use_fast boolean)
        RETURNS SETOF pg_temp.tmp_rec_reg LANGUAGE sql STABLE SECURITY INVOKER BEGIN ATOMIC
            SELECT %s FROM pg_temp.tmp_rec_slice AS source WHERE use_fast
            UNION ALL
            SELECT movement.* FROM (
                SELECT DISTINCT ON (source."dim$") source.*
                  FROM pg_temp.tmp_rec_reg AS source
                 WHERE source."active$"
                 ORDER BY source."dim$", source."period$" DESC, source."recorder$" DESC, source."rn$" DESC
            ) AS movement WHERE NOT use_fast;
        END;
    $fn$, cols_sql);

    SELECT active$, a_val$, b_val$ INTO STRICT actual_pair
      FROM pg_temp.tmp_rec_slice_last(NULL::pg_temp.tmp_rec_reg, true) WHERE dim$ = 'k1';
    ASSERT actual_pair.active$ IS TRUE AND actual_pair.a_val$ = 'ALPHA2' AND actual_pair.b_val$ = 'BETA2',
        format('md_info_register active$ synthesis / order mismatch: (%s, %s, %s)',
            actual_pair.active$, actual_pair.a_val$, actual_pair.b_val$);

    EXPLAIN (ANALYZE, TIMING OFF, FORMAT JSON)
        SELECT * FROM pg_temp.tmp_rec_slice_last(NULL::pg_temp.tmp_rec_reg, true) WHERE dim$ = 'k1'
        INTO plan;
    ASSERT NOT EXISTS (
        SELECT 1 FROM jsonb_path_query(plan, 'strict $.** ? (@."Node Type" == "Function Scan")') n
         WHERE (n ->> 'Actual Loops')::numeric > 0
    ), 'md_info_register active$ synthesized flat slice_last must inline without Function Scan';

    -- 1f. Runtime role inlining check on demo_sku_minimum and demo_feat_tariff.
    SET LOCAL ROLE r1_runtime;
    EXECUTE format('EXPLAIN (ANALYZE, TIMING OFF, FORMAT JSON) SELECT sku$, minimum$ FROM slice_last(NULL::demo_sku_minimum, $1::"demo_warehouse$_ref", TRUE::%s)', shape)
        INTO plan USING north;
    ASSERT NOT EXISTS (
        SELECT 1 FROM jsonb_path_query(plan, 'strict $.** ? (@."Node Type" == "Function Scan")') n
         WHERE (n ->> 'Actual Loops')::numeric > 0
    ) AND EXISTS (
        SELECT 1 FROM jsonb_path_query(plan, 'strict $.** ? (@."Relation Name" == "demo_sku_minimum$slice_last")') n
         WHERE (n ->> 'Actual Loops')::numeric = 1
    ), 'r1_runtime demo_sku_minimum slice_last must inline onto demo_sku_minimum$slice_last';

    EXPLAIN (ANALYZE, TIMING OFF, FORMAT JSON)
        SELECT warehouse$, rate$ FROM slice_last(NULL::demo_feat_tariff)
        INTO plan;
    ASSERT NOT EXISTS (
        SELECT 1 FROM jsonb_path_query(plan, 'strict $.** ? (@."Node Type" == "Function Scan")') n
         WHERE (n ->> 'Actual Loops')::numeric > 0
    ) AND EXISTS (
        SELECT 1 FROM jsonb_path_query(plan, 'strict $.** ? (@."Relation Name" == "demo_feat_tariff$slice_last")') n
         WHERE (n ->> 'Actual Loops')::numeric = 1
    ), 'r1_runtime demo_feat_tariff slice_last must inline onto demo_feat_tariff$slice_last';

    RESET ROLE;
    RAISE NOTICE 'PASS 1: slice_last/slice_first inlining, correctness, dated at, and attisdropped';
END $slice_checks$;

-- 2. Empty vs non-empty retained, has_children on narrow/wide branches and resource filter,
--    a_dynamic_query_nonnull_columns proofs, and fixed_settings$ fast path.
DO $view_checks$
DECLARE
    ctx a_ctx;
    res a_result;
    out_empty jsonb;
    out_ret jsonb;
    out_wide jsonb;
    out_filtered jsonb;
    out_unfiltered jsonb;
    out_grp_hdr jsonb;
    out_grp_leaf jsonb;
    out_fixed jsonb;
    grp_prefix jsonb;
    grp_uom_val text;
    base_req jsonb := '{
      "1": "00000000-0000-0000-0000-00020d89ffec",
      "2": [[4],[7],[10],[9],[5],[6],[3],[8]],
      "3": {"5": []},
      "4": {"5": [
        {"1": {"1": "00000000-0000-0000-0000-00000002fb5c", "2": true, "4": {"1": [3]}}},
        {"1": {"1": "00000000-0000-0000-0000-00000002fb5c", "2": true, "4": {"1": [7]}}},
        {"1": {"1": "00000000-0000-0000-0000-00000001fb5c", "2": true, "4": {"1": [4]}}}
      ]},
      "5": {},
      "8": [["warehouse", [0, "00000000-0000-0000-0000-000000020d76"]]],
      "6": {"1": "00000000-0000-0000-0000-00000006fa6a", "4": 35}
    }'::jsonb;
    tail_roots jsonb;
    win_sql text;
    plan jsonb;
    wide_folder uuid := (SELECT object_ref FROM demo_stock_pack_object WHERE source_key = 'family/1/1');
    empty_folder_ref uuid;
    zero_sku_ref uuid;
    sku_doc demo_sku;
    stock_nn text[];
    fixed_filter_sql jsonb;
    pantry_ref text := (SELECT ref$::text FROM demo_sku WHERE predefined_name$ = 'pantry$');
    cap_def text;
    cap_win_sql text;
BEGIN
    SELECT id INTO STRICT ctx.current_user_ref FROM a_auth_user WHERE dba AND email = '1@localhost';
    ctx.real_user_ref := ctx.current_user_ref;
    ctx.site := a_runtime_site_ref(2::smallint);
    ctx.request_mode := 'corp';
    CALL a_set_user_context(ctx);

    -- 2a. Empty retained omits __retain and never scans __base for __retained.
    win_sql := a_list_window_query_expanded(
        '{"1":"00000000-0000-0000-0000-00000006fa6a","4":3}'::jsonb,
        'demo_sku AS r',
        'true',
        'to_jsonb((r).ref$)', 'to_jsonb((r).ref$)', 'true',
        'jsonb_build_array(0, to_jsonb((r).ref$))', 'jsonb_build_array()',
        '[{"expr":"(r).ref$","direction":" ASC","slot":"key","native_type":"uuid"}]'::jsonb,
        true, 'false', false
    );
    ASSERT position('AS __retain' IN win_sql) = 0, 'Empty retained predicate must omit __retain from __base';
    ASSERT position('SELECT NULL::jsonb AS ref_value, 0::bigint AS retained_position WHERE false' IN win_sql) > 0,
        'Empty retained predicate must emit empty __retained CTE';
    EXECUTE 'EXPLAIN (ANALYZE, TIMING OFF, FORMAT JSON) ' || win_sql INTO plan;
    ASSERT EXISTS (
        SELECT 1 FROM jsonb_path_query(plan, 'strict $.** ? (@."Subplan Name" == "CTE __retained")') n
         WHERE n ->> 'Node Type' = 'Result' AND (n ->> 'Actual Rows')::numeric = 0
    ), 'Empty __retained CTE must execute as zero-row Result without scanning __base';

    -- 2b. Empty vs non-empty retained on root (page_size=3): page rows identical, retained populated.
    SELECT jsonb_agg(ref$::text) INTO STRICT tail_roots
      FROM (
          SELECT ref$ FROM demo_sku
           WHERE is_group$ AND parent$ = '00000000-0000-0000-0000-000000000d7b'::uuid
           ORDER BY description$ DESC, ref$ DESC LIMIT 2
      ) t;

    res := NULL; res.failed := false; out_empty := NULL;
    CALL a_call_www_view_query(ctx, res,
        jsonb_set(base_req, '{6,4}', '3'::jsonb) || '{"7":{"1":1,"2":[],"3":null,"5":[],"6":1,"8":[]}}'::jsonb,
        out_empty);
    ASSERT NOT res.failed AND jsonb_array_length(out_empty #> '{4,3}') = 3
        AND jsonb_array_length(out_empty #> '{4,5}') = 0, 'Empty retained root page failed';

    res := NULL; res.failed := false; out_ret := NULL;
    CALL a_call_www_view_query(ctx, res,
        jsonb_set(base_req, '{6,4}', '3'::jsonb) || jsonb_build_object('7',
            jsonb_build_object('1', 1, '2', '[]'::jsonb, '3', null, '5', '[]'::jsonb, '6', 1, '8', tail_roots)),
        out_ret);
    ASSERT NOT res.failed AND (out_ret #> '{4,3}') = (out_empty #> '{4,3}')
        AND jsonb_array_length(out_ret #> '{4,5}') = 2, 'Non-empty retained root page diverged';

    -- 2c. Wide branch (60 SKUs, page 35): all leaf rows report has_children = false.
    res := NULL; res.failed := false; out_wide := NULL;
    CALL a_call_www_view_query(ctx, res,
        base_req || jsonb_build_object('7',
            jsonb_build_object('1', 1, '2', '[]'::jsonb, '3', wide_folder::text, '5', '[]'::jsonb, '6', 1, '8', '[]'::jsonb)),
        out_wide);
    ASSERT NOT res.failed AND jsonb_array_length(out_wide #> '{4,3}') = 35
        AND NOT EXISTS (
            SELECT 1 FROM jsonb_array_elements(out_wide #> '{4,3}') row_el
             WHERE (row_el -> 2)::boolean IS DISTINCT FROM false
        ), 'Wide SKU leaf branch must report has_children = false for every SKU row';

    -- 2d. has_children with resource filter (quantity$ > 0):
    --     A temporary root folder whose only child SKU has quantity$ = 0 must report
    --     has_children = true without filter and has_children = false with quantity$ > 0.
    sku_doc := NULL;
    sku_doc.is_group$ := true;
    sku_doc.is_deleted$ := false;
    sku_doc.description$ := 'AAA_ZeroStockProbeFolder';
    sku_doc.parent$ := '00000000-0000-0000-0000-000000000d7b'::uuid;
    res := NULL; res.failed := false;
    CALL a_call_save_obj(ctx, res, sku_doc);
    ASSERT NOT res.failed, format('Failed to create probe folder: %s', res.msg);
    empty_folder_ref := sku_doc.ref$;

    sku_doc := NULL;
    sku_doc.is_group$ := false;
    sku_doc.is_deleted$ := false;
    sku_doc.description$ := 'AAA_ZeroStockProbeItem';
    sku_doc.parent$ := empty_folder_ref;
    sku_doc.kind$ := (SELECT ref$ FROM demo_sku_kind LIMIT 1);
    sku_doc.uom$ := (SELECT ref$ FROM demo_uom LIMIT 1);
    res := NULL; res.failed := false;
    CALL a_call_save_obj(ctx, res, sku_doc);
    ASSERT NOT res.failed, format('Failed to create probe SKU: %s', res.msg);
    zero_sku_ref := sku_doc.ref$;

    res := NULL; res.failed := false; out_unfiltered := NULL;
    CALL a_call_www_view_query(ctx, res,
        base_req || '{"7":{"1":1,"2":[],"3":null,"5":[],"6":1,"8":[]}}'::jsonb,
        out_unfiltered);
    ASSERT NOT res.failed AND EXISTS (
        SELECT 1 FROM jsonb_array_elements(out_unfiltered #> '{4,3}') row_el
         WHERE row_el ->> 1 = empty_folder_ref::text AND (row_el -> 2)::boolean = true
    ), 'Unfiltered root must report has_children = true for probe folder';

    res := NULL; res.failed := false; out_filtered := NULL;
    CALL a_call_www_view_query(ctx, res,
        jsonb_set(base_req, '{3}', jsonb_build_object('5', jsonb_build_array(jsonb_build_object(
            '1', jsonb_build_object(
                '1', '00000000-0000-0000-0000-00000001fb5e',
                '4', true,
                '8', '{"1":[7]}'::jsonb,
                '9', '{"1":[2, 0]}'::jsonb
            )
        )))) || '{"7":{"1":1,"2":[],"3":null,"5":[],"6":1,"8":[]}}'::jsonb,
        out_filtered);
    ASSERT NOT res.failed AND EXISTS (
        SELECT 1 FROM jsonb_array_elements(out_filtered #> '{4,3}') row_el
         WHERE row_el ->> 1 = empty_folder_ref::text AND (row_el -> 2)::boolean = false
    ), format('quantity$ > 0 filter must report has_children = false for folder with only zero-stock child: %s', res.msg);

    -- 2e. a_dynamic_query_nonnull_columns positive and negative cases.
    stock_nn := a_dynamic_query_nonnull_columns('demo_stock_report$rows$'::regclass);
    ASSERT 'parent$' = ANY(stock_nn) AND 'ref$' = ANY(stock_nn)
        AND NOT ('quantity$' = ANY(stock_nn)) AND NOT ('minimum$' = ANY(stock_nn))
        AND NOT ('uom$' = ANY(stock_nn)),
        format('Unexpected nonnull_columns for demo_stock_report$rows$: %s', stock_nn);

    CREATE TEMP TABLE nn_a (id int NOT NULL, opt int, val int NOT NULL);
    CREATE TEMP TABLE nn_b (id int NOT NULL, bval int NOT NULL);
    CREATE TEMP TABLE nn_nv (id int);
    ALTER TABLE nn_nv ADD CONSTRAINT nn_nv_id_nn NOT NULL id NOT VALID;
    CREATE TEMP TABLE nn_parent (id int NOT NULL, parent_id int NOT NULL NO INHERIT);
    CREATE TEMP TABLE nn_child () INHERITS (nn_parent);
    INSERT INTO nn_child (id, parent_id) VALUES (2, NULL);
    CREATE TEMP VIEW v_nn_left AS SELECT a.id AS a_id, a.opt AS a_opt, b.bval AS b_val FROM nn_a a LEFT JOIN nn_b b ON b.id = a.id;
    CREATE TEMP VIEW v_nn_right AS SELECT a.id AS a_id, b.bval AS b_val FROM nn_a a RIGHT JOIN nn_b b ON b.id = a.id;
    CREATE TEMP VIEW v_nn_full AS SELECT a.id AS a_id, b.bval AS b_val FROM nn_a a FULL JOIN nn_b b ON b.id = a.id;
    CREATE TEMP VIEW v_nn_union AS SELECT a.id AS a_id FROM nn_a a UNION ALL SELECT b.id FROM nn_b b;
    CREATE TEMP VIEW v_nn_agg AS SELECT a.id AS a_id, count(*) AS cnt FROM nn_a a GROUP BY a.id;
    CREATE TEMP VIEW v_nn_subq AS SELECT s.id AS a_id FROM (SELECT id FROM nn_a) s;
    CREATE TEMP VIEW v_nn_cte AS WITH c AS (SELECT id FROM nn_a) SELECT c.id AS a_id FROM c;
    CREATE TEMP VIEW v_nn_expr AS SELECT coalesce(a.id, 0) AS a_id, a.val AS a_val FROM nn_a a;
    CREATE TEMP VIEW v_nn_notvalid AS SELECT n.id AS n_id FROM nn_nv n;
    CREATE TEMP VIEW v_nn_noinh AS SELECT p.id, p.parent_id FROM nn_parent p;
    CREATE TEMP VIEW v_nn_quoted AS SELECT a.id AS "weird name", a.val AS "has""quote" FROM nn_a a;

    ASSERT a_dynamic_query_nonnull_columns('v_nn_left'::regclass) = ARRAY['a_id'];
    ASSERT a_dynamic_query_nonnull_columns('v_nn_right'::regclass) = ARRAY['b_val'];
    ASSERT a_dynamic_query_nonnull_columns('v_nn_full'::regclass) = '{}'::text[];
    ASSERT a_dynamic_query_nonnull_columns('v_nn_union'::regclass) = '{}'::text[];
    ASSERT a_dynamic_query_nonnull_columns('v_nn_agg'::regclass) = '{}'::text[];
    ASSERT a_dynamic_query_nonnull_columns('v_nn_subq'::regclass) = '{}'::text[];
    ASSERT a_dynamic_query_nonnull_columns('v_nn_cte'::regclass) = '{}'::text[];
    ASSERT a_dynamic_query_nonnull_columns('v_nn_expr'::regclass) = ARRAY['a_val'];
    ASSERT a_dynamic_query_nonnull_columns('v_nn_notvalid'::regclass) = '{}'::text[];
    ASSERT a_dynamic_query_nonnull_columns('v_nn_noinh'::regclass) = ARRAY['id'],
        format('NOT NULL NO INHERIT column must not be treated as nonnull: %s',
            a_dynamic_query_nonnull_columns('v_nn_noinh'::regclass));
    ASSERT a_dynamic_query_nonnull_columns('v_nn_quoted'::regclass) = ARRAY['weird name', 'has"quote'],
        format('Quoted view column names must resolve unescaped via pg_attribute: %s',
            a_dynamic_query_nonnull_columns('v_nn_quoted'::regclass));

    -- 2f. Ordinary grouping (v_branch_mode = 2: headers + detail leaves) on custom query
    --     with v_defer_page_payload = true.
    res := NULL; res.failed := false; out_grp_hdr := NULL;
    CALL a_call_www_view_query(ctx, res,
        base_req || '{"7":{"1":2,"2":[[6]],"3":[]}}'::jsonb,
        out_grp_hdr);
    ASSERT NOT res.failed AND jsonb_array_length(out_grp_hdr #> '{4,3}') >= 3
        AND NOT EXISTS (
            SELECT 1 FROM jsonb_array_elements(out_grp_hdr #> '{4,3}') row_el
             WHERE (row_el ->> 0)::integer <> 2 OR (row_el -> 2)::boolean IS DISTINCT FROM true
        ), format('Ordinary grouped headers failed on custom query: %s', res.msg);

    SELECT row_el -> 1, row_el #>> '{1,0,2}'
      INTO STRICT grp_prefix, grp_uom_val
      FROM jsonb_array_elements(out_grp_hdr #> '{4,3}') row_el
     WHERE row_el #> '{1,0,2}' IS DISTINCT FROM 'null'::jsonb
     LIMIT 1;

    res := NULL; res.failed := false; out_grp_leaf := NULL;
    CALL a_call_www_view_query(ctx, res,
        base_req || jsonb_build_object('7', jsonb_build_object('1', 2, '2', '[[6]]'::jsonb, '3', grp_prefix)),
        out_grp_leaf);
    ASSERT NOT res.failed AND jsonb_array_length(out_grp_leaf #> '{4,3}') >= 1
        AND NOT EXISTS (
            SELECT 1 FROM jsonb_array_elements(out_grp_leaf #> '{4,3}') row_el
             WHERE (row_el ->> 0)::integer <> 1
                OR (row_el -> 2)::boolean IS DISTINCT FROM false
                OR row_el #>> '{3,5}' IS DISTINCT FROM grp_uom_val
        ), format('Ordinary grouped detail leaves failed on custom query: %s', res.msg);

    -- 2g. fixed_settings$ fast path still applies non-default fixed_settings$.filter$ ('5')
    --     and fixed_settings$.order$ ('6').
    fixed_filter_sql := jsonb_build_object(
        '5', jsonb_build_object(
            '5', jsonb_build_array(jsonb_build_object(
                '1', jsonb_build_object(
                    '1', '00000000-0000-0000-0000-00000013fb5e',
                    '4', true,
                    '8', '{"1":[4]}'::jsonb,
                    '9', '{"1":[3, "Rolled oats"]}'::jsonb
                )
            ))
        )
    );
    EXECUTE 'UPDATE md_dynamic_view SET fixed_settings$ = '
        || a_conf_json_value_sql('field', '1fb63', 'e', fixed_filter_sql)
        || ' WHERE ref$ = ''00000000-0000-0000-0000-00020d89ffec''::uuid';

    res := NULL; res.failed := false; out_fixed := NULL;
    CALL a_call_www_view_query(ctx, res,
        base_req || jsonb_build_object('7',
            jsonb_build_object('1', 1, '2', '[]'::jsonb, '3', pantry_ref, '5', '[]'::jsonb, '6', 1, '8', '[]'::jsonb)),
        out_fixed);
    ASSERT NOT res.failed AND jsonb_array_length(out_fixed #> '{4,3}') = 1
        AND (out_fixed #>> '{4,3,0,3,0}') = 'Rolled oats',
        format('Non-empty fixed_settings$.filter$ was not applied: %s %s', res.msg, out_fixed);

    -- fixed_settings$.order$ ('6'): DESC puts Rolled oats before Black tea; ASC puts Black tea before Rolled oats.
    fixed_filter_sql := jsonb_build_object(
        '6', jsonb_build_object(
            '5', jsonb_build_array(jsonb_build_object(
                '1', jsonb_build_object(
                    '1', '00000000-0000-0000-0000-00000002fb5c',
                    '2', true,
                    '4', '{"1":[4]}'::jsonb
                )
            ))
        )
    );
    EXECUTE 'UPDATE md_dynamic_view SET fixed_settings$ = '
        || a_conf_json_value_sql('field', '1fb63', 'e', fixed_filter_sql)
        || ' WHERE ref$ = ''00000000-0000-0000-0000-00020d89ffec''::uuid';

    res := NULL; res.failed := false; out_fixed := NULL;
    CALL a_call_www_view_query(ctx, res,
        jsonb_set(base_req, '{4}', '{"5":[]}'::jsonb) || jsonb_build_object('7',
            jsonb_build_object('1', 1, '2', '[]'::jsonb, '3', pantry_ref, '5', '[]'::jsonb, '6', 1, '8', '[]'::jsonb)),
        out_fixed);
    ASSERT NOT res.failed AND jsonb_array_length(out_fixed #> '{4,3}') = 2
        AND (out_fixed #>> '{4,3,0,3,0}') = 'Rolled oats'
        AND (out_fixed #>> '{4,3,1,3,0}') = 'Black tea',
        format('Non-empty fixed_settings$.order$ DESC was not applied: %s %s', res.msg, out_fixed);

    fixed_filter_sql := jsonb_build_object(
        '6', jsonb_build_object(
            '5', jsonb_build_array(jsonb_build_object(
                '1', jsonb_build_object(
                    '1', '00000000-0000-0000-0000-00000001fb5c',
                    '2', true,
                    '4', '{"1":[4]}'::jsonb
                )
            ))
        )
    );
    EXECUTE 'UPDATE md_dynamic_view SET fixed_settings$ = '
        || a_conf_json_value_sql('field', '1fb63', 'e', fixed_filter_sql)
        || ' WHERE ref$ = ''00000000-0000-0000-0000-00020d89ffec''::uuid';

    res := NULL; res.failed := false; out_fixed := NULL;
    CALL a_call_www_view_query(ctx, res,
        jsonb_set(base_req, '{4}', '{"5":[]}'::jsonb) || jsonb_build_object('7',
            jsonb_build_object('1', 1, '2', '[]'::jsonb, '3', pantry_ref, '5', '[]'::jsonb, '6', 1, '8', '[]'::jsonb)),
        out_fixed);
    ASSERT NOT res.failed AND jsonb_array_length(out_fixed #> '{4,3}') = 2
        AND (out_fixed #>> '{4,3,0,3,0}') = 'Black tea'
        AND (out_fixed #>> '{4,3,1,3,0}') = 'Rolled oats',
        format('Non-empty fixed_settings$.order$ ASC was not applied: %s %s', res.msg, out_fixed);

    -- 2h. Plain flat custom query without register functions (demo_feat_dashboard.windows_rows$)
    --     uses __base AS NOT MATERIALIZED, while demo_stock_report$rows$ uses __base AS MATERIALIZED.
    cap_def := replace(pg_get_functiondef('a_call_www_view_query(a_ctx,a_result,jsonb,jsonb,uuid,boolean)'::regprocedure), E'\r\n', E'\n');
    cap_def := regexp_replace(
        cap_def,
        'CREATE OR REPLACE PROCEDURE [^.]+\.a_call_www_view_query\([\s\S]*?\)\s*LANGUAGE plpgsql\s*AS \$procedure\$',
        'CREATE OR REPLACE PROCEDURE pg_temp.capture_view_win_sql(IN ctx a_ctx, INOUT result a_result, IN in_json jsonb, INOUT out_json jsonb, INOUT out_win_sql text, IN in_target_ref uuid DEFAULT NULL, IN in_admit_only boolean DEFAULT false) LANGUAGE plpgsql AS $procedure$',
        'i'
    );
    cap_def := regexp_replace(
        cap_def,
        'SELECT executed\.row_count, executed\.rows INTO v_row_count, v_rows\s+FROM a_execute_rls_list_query\(a_list_window_query_expanded\(([\s\S]*?)\),\s*NULL,\s*current_schema\(\),\s*v_request_bindings\)\s*AS\s*executed;',
        'out_win_sql := a_list_window_query_expanded(\1); RETURN;'
    );
    EXECUTE cap_def;

    res := NULL; res.failed := false; out_fixed := NULL; cap_win_sql := NULL;
    CALL pg_temp.capture_view_win_sql(ctx, res, '{
        "1": "00000000-0000-0000-0000-00020a3cffec",
        "2": [[1], [2]],
        "3": {"5": []},
        "4": {"5": []},
        "5": {},
        "6": {"1": "00000000-0000-0000-0000-00000006fa6a", "4": 35}
    }'::jsonb, out_fixed, cap_win_sql);
    ASSERT NOT res.failed AND cap_win_sql LIKE '%__base AS NOT MATERIALIZED (%',
        format('Plain flat custom query without registers must use NOT MATERIALIZED: %s', left(coalesce(cap_win_sql, res.msg::text), 400));

    res := NULL; res.failed := false; out_fixed := NULL; cap_win_sql := NULL;
    CALL pg_temp.capture_view_win_sql(ctx, res, base_req, out_fixed, cap_win_sql);
    ASSERT NOT res.failed AND cap_win_sql LIKE '%__base AS MATERIALIZED (%',
        format('Register-backed custom query demo_stock_report$rows$ must use MATERIALIZED: %s', left(coalesce(cap_win_sql, res.msg::text), 400));

    RAISE NOTICE 'PASS 2: retained, has_children (wide + resource filter), nonnull AST proofs, ordinary grouping, fixed_settings$ filter/order, and MATERIALIZED gating';
END $view_checks$;

ROLLBACK;
\echo PASS PostgreSQL slice and Dynamic View window regression suite
