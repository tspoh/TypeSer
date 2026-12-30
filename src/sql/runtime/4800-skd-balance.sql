-- SKD Balance & Periodization runtime functions (SKDR-BAL-07).
-- Pure PostgreSQL 18 SQL/PLpgSQL implementation mirroring src/platform/skd/balance-engine.ts.
-- Does NOT use LAST_VALUE ... IGNORE NULLS (unsupported in PG 18); uses LATERAL neighbor lookups.
-- Preserves exact typed JSONB values distinguishing {"kind":"decimal","raw":"0"} from {"kind":"null","raw":null}.

CREATE OR REPLACE FUNCTION a_skd_period_grain_rank(p_grain text)
RETURNS integer
LANGUAGE sql IMMUTABLE AS $$
    SELECT CASE lower(coalesce(p_grain, ''))
        WHEN 'second' THEN 1
        WHEN 'minute' THEN 2
        WHEN 'hour' THEN 3
        WHEN 'day' THEN 4
        WHEN 'week' THEN 5
        WHEN 'ten_days' THEN 6
        WHEN 'month' THEN 7
        WHEN 'quarter' THEN 8
        WHEN 'half_year' THEN 9
        WHEN 'year' THEN 10
        ELSE NULL
    END;
$$;
REVOKE ALL ON FUNCTION a_skd_period_grain_rank(text) FROM PUBLIC, r1_runtime;

DROP FUNCTION IF EXISTS a_skd_infer_period_grain(text) CASCADE;
DROP FUNCTION IF EXISTS a_skd_parse_balance_stem(text) CASCADE;

-- SKM-10: Uniform period date alignment across day, week (ISO Monday), ten_days (1/11/21), month, quarter, half_year, year.
CREATE OR REPLACE FUNCTION a_skd_align_period_date(p_date date, p_grain text)
RETURNS date
LANGUAGE sql IMMUTABLE STRICT AS $$
    SELECT CASE lower(p_grain)
        WHEN 'week' THEN date_trunc('week', p_date::timestamp)::date
        WHEN 'ten_days' THEN make_date(
            extract(year FROM p_date)::int,
            extract(month FROM p_date)::int,
            CASE WHEN extract(day FROM p_date) <= 10 THEN 1
                 WHEN extract(day FROM p_date) <= 20 THEN 11
                 ELSE 21 END
        )
        WHEN 'month' THEN date_trunc('month', p_date::timestamp)::date
        WHEN 'quarter' THEN date_trunc('quarter', p_date::timestamp)::date
        WHEN 'half_year' THEN make_date(
            extract(year FROM p_date)::int,
            CASE WHEN extract(month FROM p_date) <= 6 THEN 1 ELSE 7 END,
            1
        )
        WHEN 'year' THEN date_trunc('year', p_date::timestamp)::date
        ELSE p_date
    END;
$$;
REVOKE ALL ON FUNCTION a_skd_align_period_date(date, text) FROM PUBLIC, r1_runtime;

CREATE OR REPLACE FUNCTION a_skd_step_period_date(p_date date, p_grain text)
RETURNS date
LANGUAGE sql IMMUTABLE STRICT AS $$
    SELECT CASE lower(p_grain)
        WHEN 'day' THEN p_date + 1
        WHEN 'week' THEN p_date + 7
        WHEN 'ten_days' THEN
            CASE
                WHEN extract(day FROM p_date) < 11 THEN make_date(extract(year FROM p_date)::int, extract(month FROM p_date)::int, 11)
                WHEN extract(day FROM p_date) < 21 THEN make_date(extract(year FROM p_date)::int, extract(month FROM p_date)::int, 21)
                ELSE (date_trunc('month', p_date::timestamp) + interval '1 month')::date
            END
        WHEN 'month' THEN (date_trunc('month', p_date::timestamp) + interval '1 month')::date
        WHEN 'quarter' THEN (date_trunc('quarter', p_date::timestamp) + interval '3 months')::date
        WHEN 'half_year' THEN (a_skd_align_period_date(p_date, 'half_year')::timestamp + interval '6 months')::date
        WHEN 'year' THEN (date_trunc('year', p_date::timestamp) + interval '1 year')::date
        ELSE p_date + 1
    END;
$$;
REVOKE ALL ON FUNCTION a_skd_step_period_date(date, text) FROM PUBLIC, r1_runtime;

-- SKM-14: Canonical structural JSONB key array for dimension/group/pivot tuples (immune to '|' and '=').
CREATE OR REPLACE FUNCTION a_skd_bal_struct_key(p_values jsonb, p_fields text[])
RETURNS jsonb
LANGUAGE sql IMMUTABLE AS $$
    SELECT coalesce(
        (SELECT jsonb_agg(
            jsonb_build_array(
                f,
                coalesce(p_values->f->>'kind', 'null'),
                CASE WHEN p_values->f IS NULL OR p_values->f->>'kind' = 'null' OR jsonb_typeof(p_values->f->'raw') = 'null'
                     THEN 'null'::jsonb
                     ELSE to_jsonb(p_values->f->>'raw') END
            ) ORDER BY ord
        ) FROM unnest(coalesce(p_fields, ARRAY[]::text[])) WITH ORDINALITY t(f, ord)),
        '[]'::jsonb
    );
$$;
REVOKE ALL ON FUNCTION a_skd_bal_struct_key(jsonb, text[]) FROM PUBLIC, r1_runtime;

CREATE OR REPLACE FUNCTION a_skd_bal_typed_null()
RETURNS jsonb
LANGUAGE sql IMMUTABLE AS $$
    SELECT '{"kind":"null","raw":null}'::jsonb;
$$;
REVOKE ALL ON FUNCTION a_skd_bal_typed_null() FROM PUBLIC, r1_runtime;

CREATE OR REPLACE FUNCTION a_skd_typed_decimal(p_val numeric)
RETURNS jsonb
LANGUAGE sql IMMUTABLE AS $$
    SELECT CASE
        WHEN p_val IS NULL THEN '{"kind":"null","raw":null}'::jsonb
        WHEN p_val = 0 THEN jsonb_build_object('kind', 'decimal', 'raw', '0', 'scale', 0)
        ELSE jsonb_build_object('kind', 'decimal', 'raw', trim_scale(p_val)::text, 'scale', scale(trim_scale(p_val)))
    END;
$$;
REVOKE ALL ON FUNCTION a_skd_typed_decimal(numeric) FROM PUBLIC, r1_runtime;

CREATE OR REPLACE FUNCTION a_skd_bal_json_to_numeric(p_val jsonb)
RETURNS numeric
LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE
    v_raw text;
BEGIN
    IF p_val IS NULL OR p_val = 'null'::jsonb THEN
        RETURN NULL;
    END IF;
    IF jsonb_typeof(p_val) = 'object' THEN
        IF p_val->>'kind' IN ('decimal', 'integer') AND p_val->>'raw' IS NOT NULL THEN
            v_raw := btrim(p_val->>'raw');
            IF v_raw ~ '^[+-]?([0-9]+([.][0-9]*)?|[.][0-9]+)([eE][+-]?[0-9]+)?$' THEN
                RETURN v_raw::numeric;
            END IF;
        END IF;
        RETURN NULL;
    END IF;
    IF jsonb_typeof(p_val) IN ('number', 'string') THEN
        v_raw := btrim(coalesce(p_val #>> '{}', ''));
        IF v_raw ~ '^[+-]?([0-9]+([.][0-9]*)?|[.][0-9]+)([eE][+-]?[0-9]+)?$' THEN
            RETURN v_raw::numeric;
        END IF;
    END IF;
    RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION a_skd_bal_json_to_numeric(jsonb) FROM PUBLIC, r1_runtime;

-- Validates balance roles (B30, B31, R34, R35), period numbering & nesting (B45, B46),
-- dimension key preservation (B02 vs R29), period renumbering (R41, R44), and hidden dependencies.
CREATE OR REPLACE FUNCTION a_skd_validate_balance_roles(
    p_fields jsonb,
    p_options jsonb DEFAULT '{}'::jsonb
)
RETURNS jsonb
LANGUAGE plpgsql STABLE AS $$
DECLARE
    v_acc_groups jsonb := '[]'::jsonb;
    v_diags jsonb := '[]'::jsonb;
    v_pairs jsonb := '[]'::jsonb;
    v_periods jsonb := '[]'::jsonb;
    v_dims jsonb := '[]'::jsonb;
    v_hidden jsonb := '[]'::jsonb;
    v_pre_agg boolean := coalesce((p_options->>'sourcePreAggregated')::boolean, false);
    v_dropped jsonb := coalesce(p_options->'droppedDimensionKeys', '[]'::jsonb);
    v_req_periods jsonb := p_options->'requestedPeriodFields';
    v_sel_fields jsonb := p_options->'selectedOutputFields';
    v_turn_map jsonb := coalesce(p_options->'turnoverFieldMap', '{}'::jsonb);
    v_period_grains jsonb := coalesce(p_options->'periodGrains', '{}'::jsonb);
    v_dim_list text[] := ARRAY[]::text[];
    v_mismatch_fields text[] := ARRAY[]::text[];
    v_all_groups text[] := ARRAY[]::text[];
    v_group text;
    v_rec record;
    v_rec2 record;
    v_open_count int;
    v_close_count int;
    v_open_f text;
    v_close_f text;
    v_open_stem text;
    v_close_stem text;
    v_open_expl boolean;
    v_close_expl boolean;
    v_partner_no_role boolean;
    v_turn_f text;
    v_eff int;
    v_kept boolean;
    v_req boolean;
    v_idx int;
    v_seen_nums int[] := ARRAY[]::int[];
    v_num_valid boolean := true;
    v_has_error boolean;
    v_f text;
    v_cand text;
    v_cands text[];
BEGIN
    -- 1. Dimension keys & key reduction guard (B02 vs R29)
    SELECT coalesce(array_agg(f->>'field'), ARRAY[]::text[])
      INTO v_dim_list
      FROM jsonb_array_elements(coalesce(p_fields, '[]'::jsonb)) AS f
     WHERE coalesce((f->'role'->>'dimension')::boolean, false) = true;

    FOR v_f IN SELECT jsonb_array_elements_text(v_dropped) LOOP
        IF v_f = ANY(v_dim_list) THEN
            IF NOT v_pre_agg THEN
                v_diags := v_diags || jsonb_build_array(jsonb_build_object(
                    'code', 'balance_dimension_key_required',
                    'severity', 'error',
                    'field', v_f,
                    'message', format('Dimension key %L cannot be eliminated on a non-pre-aggregated balance dataset', v_f)
                ));
            ELSE
                v_dim_list := array_remove(v_dim_list, v_f);
            END IF;
        END IF;
    END LOOP;
    v_dims := coalesce(to_jsonb(v_dim_list), '[]'::jsonb);

    -- 2. Balance role & pair validation (B30, B31, R34, R35, SKB-13 accounting roles) — strictly metadata-driven (SKB-02, zero English regexes)
    -- Report balance fields missing explicit balanceType ('opening' or 'closing')
    FOR v_rec IN
        SELECT f->>'field' AS field_name
          FROM jsonb_array_elements(coalesce(p_fields, '[]'::jsonb)) AS f
         WHERE coalesce((f->'role'->>'balance')::boolean, false) = true
           AND coalesce(f->'role'->>'balanceType', '') NOT IN ('opening', 'closing')
    LOOP
        v_diags := v_diags || jsonb_build_array(jsonb_build_object(
            'code', 'balance_type_missing',
            'severity', 'error',
            'field', v_rec.field_name,
            'message', format('Balance field %L must specify balanceType (opening or closing)', v_rec.field_name)
        ));
    END LOOP;

    -- Build accounting balance groups (SKB-13 ОСВ: account, accountField, accountTypeExpression, accountingBalanceType)
    DECLARE
        v_default_acc_field text;
        v_acc_rec record;
        v_acc_type_expr text;
        v_orphan_opens jsonb := '[]'::jsonb;
        v_orphan_closes jsonb := '[]'::jsonb;
        v_pair_mis int;
        v_k int;
        v_op_item jsonb;
        v_cl_item jsonb;
        v_acc_side text;
        v_acc_field text;
    BEGIN
        SELECT f->>'field' INTO v_default_acc_field
          FROM jsonb_array_elements(coalesce(p_fields, '[]'::jsonb)) AS f
         WHERE coalesce((f->'role'->>'account')::boolean, false) = true
         LIMIT 1;

        -- Validate any accountingBalanceType field has an accountField or role.account=true field
        FOR v_rec IN
            SELECT f->>'field' AS field_name
              FROM jsonb_array_elements(coalesce(p_fields, '[]'::jsonb)) AS f
             WHERE coalesce((f->'role'->>'balance')::boolean, false) = true
               AND coalesce(f->'role'->>'accountingBalanceType', '') IN ('debit', 'credit')
               AND coalesce(nullif(btrim(f->'role'->>'accountField'), ''), v_default_acc_field, '') = ''
        LOOP
            v_diags := v_diags || jsonb_build_array(jsonb_build_object(
                'code', 'accounting_account_field_missing',
                'severity', 'error',
                'field', v_rec.field_name,
                'message', format('Accounting balance field %L requires an accountField or a field with role.account=true', v_rec.field_name)
            ));
        END LOOP;

        FOR v_acc_rec IN
            SELECT
                coalesce(nullif(btrim(f->'role'->>'balanceGroup'), ''), 'default') AS base_grp,
                (array_agg(coalesce(nullif(btrim(f->'role'->>'accountField'), ''), v_default_acc_field)))[1] AS acc_field,
                (array_agg(f->>'field') FILTER (WHERE f->'role'->>'balanceType' = 'opening' AND f->'role'->>'accountingBalanceType' = 'debit'))[1] AS open_dr,
                (array_agg(f->>'field') FILTER (WHERE f->'role'->>'balanceType' = 'opening' AND f->'role'->>'accountingBalanceType' = 'credit'))[1] AS open_cr,
                (array_agg(f->>'field') FILTER (WHERE f->'role'->>'balanceType' = 'closing' AND f->'role'->>'accountingBalanceType' = 'debit'))[1] AS close_dr,
                (array_agg(f->>'field') FILTER (WHERE f->'role'->>'balanceType' = 'closing' AND f->'role'->>'accountingBalanceType' = 'credit'))[1] AS close_cr,
                (array_agg(nullif(btrim(f->'role'->>'accountTypeExpression'), '')) FILTER (WHERE nullif(btrim(f->'role'->>'accountTypeExpression'), '') IS NOT NULL))[1] AS field_type_expr
              FROM jsonb_array_elements(coalesce(p_fields, '[]'::jsonb)) AS f
             WHERE coalesce((f->'role'->>'balance')::boolean, false) = true
               AND coalesce(f->'role'->>'accountingBalanceType', '') IN ('debit', 'credit')
               AND coalesce(nullif(btrim(f->'role'->>'accountField'), ''), v_default_acc_field, '') <> ''
             GROUP BY 1
             ORDER BY 1
        LOOP
            SELECT nullif(btrim(f->'role'->>'accountTypeExpression'), '') INTO v_acc_type_expr
              FROM jsonb_array_elements(coalesce(p_fields, '[]'::jsonb)) AS f
             WHERE f->>'field' = v_acc_rec.acc_field
             LIMIT 1;
            v_acc_type_expr := coalesce(v_acc_type_expr, v_acc_rec.field_type_expr);
            v_acc_groups := v_acc_groups || jsonb_build_array(jsonb_build_object(
                'groupName', v_acc_rec.base_grp,
                'accountField', v_acc_rec.acc_field,
                'accountTypeExpression', v_acc_type_expr,
                'openingDebitField', v_acc_rec.open_dr,
                'openingCreditField', v_acc_rec.open_cr,
                'closingDebitField', v_acc_rec.close_dr,
                'closingCreditField', v_acc_rec.close_cr
            ));
            IF v_acc_rec.acc_field IS NOT NULL AND NOT (v_acc_rec.acc_field = ANY(v_dim_list)) THEN
                v_dim_list := array_append(v_dim_list, v_acc_rec.acc_field);
                v_dims := coalesce(to_jsonb(v_dim_list), '[]'::jsonb);
            END IF;
        END LOOP;

        -- Group all valid-type balance fields by explicit balanceGroup (and accounting side when present)
        SELECT coalesce(array_agg(DISTINCT grp ORDER BY grp), ARRAY[]::text[])
          INTO v_all_groups
          FROM (
              SELECT
                  CASE WHEN coalesce(f->'role'->>'accountingBalanceType', '') IN ('debit', 'credit')
                       THEN coalesce(nullif(btrim(f->'role'->>'balanceGroup'), ''), 'default') || ':' || (f->'role'->>'accountingBalanceType')
                       ELSE coalesce(nullif(btrim(f->'role'->>'balanceGroup'), ''), 'default')
                  END AS grp
                FROM jsonb_array_elements(coalesce(p_fields, '[]'::jsonb)) AS f
               WHERE coalesce((f->'role'->>'balance')::boolean, false) = true
                 AND coalesce(f->'role'->>'balanceType', '') IN ('opening', 'closing')
          ) g;

        FOREACH v_group IN ARRAY v_all_groups LOOP
            WITH bal AS (
                SELECT
                    f->>'field' AS field_name,
                    f->'role'->>'balanceType' AS btype,
                    nullif(f->'role'->>'accountingBalanceType', '') AS acc_side,
                    coalesce(nullif(btrim(f->'role'->>'accountField'), ''), v_default_acc_field) AS acc_field,
                    CASE WHEN coalesce(f->'role'->>'accountingBalanceType', '') IN ('debit', 'credit')
                         THEN coalesce(nullif(btrim(f->'role'->>'balanceGroup'), ''), 'default') || ':' || (f->'role'->>'accountingBalanceType')
                         ELSE coalesce(nullif(btrim(f->'role'->>'balanceGroup'), ''), 'default')
                    END AS grp
                FROM jsonb_array_elements(coalesce(p_fields, '[]'::jsonb)) AS f
                WHERE coalesce((f->'role'->>'balance')::boolean, false) = true
                  AND coalesce(f->'role'->>'balanceType', '') IN ('opening', 'closing')
            )
            SELECT
                count(*) FILTER (WHERE btype = 'opening'),
                count(*) FILTER (WHERE btype = 'closing'),
                (array_agg(field_name) FILTER (WHERE btype = 'opening'))[1],
                (array_agg(field_name) FILTER (WHERE btype = 'closing'))[1],
                (array_agg(acc_side) FILTER (WHERE acc_side IN ('debit', 'credit')))[1],
                (array_agg(acc_field) FILTER (WHERE acc_field IS NOT NULL))[1]
              INTO v_open_count, v_close_count, v_open_f, v_close_f, v_acc_side, v_acc_field
              FROM bal
             WHERE grp = v_group;

            IF v_open_count = 1 AND v_close_count = 1 THEN
                v_turn_f := v_turn_map->>v_group;
                IF v_turn_f IS NULL THEN
                    SELECT f->>'field' INTO v_turn_f
                      FROM jsonb_array_elements(coalesce(p_fields, '[]'::jsonb)) AS f
                     WHERE coalesce((f->'role'->>'balance')::boolean, false) = false
                       AND (coalesce((f->'role'->>'turnover')::boolean, false) = true
                            OR f->'role'->>'balanceType' = 'turnover')
                       AND coalesce(nullif(btrim(coalesce(f->'role'->>'turnoverGroup', f->'role'->>'balanceGroup')), ''), 'default') = v_group
                     LIMIT 1;
                END IF;
                v_pairs := v_pairs || jsonb_build_array(jsonb_build_object(
                    'groupName', v_group,
                    'openingField', v_open_f,
                    'closingField', v_close_f,
                    'turnoverField', v_turn_f
                ) || CASE WHEN v_acc_side IN ('debit', 'credit')
                          THEN jsonb_build_object('accountingBalanceType', v_acc_side, 'accountField', v_acc_field)
                          ELSE '{}'::jsonb END);
            ELSIF v_close_count > 0 AND v_open_count = 0 THEN
                FOR v_rec2 IN
                    SELECT f->>'field' AS field_name
                      FROM jsonb_array_elements(coalesce(p_fields, '[]'::jsonb)) AS f
                     WHERE coalesce((f->'role'->>'balance')::boolean, false) = true
                       AND f->'role'->>'balanceType' = 'closing'
                       AND CASE WHEN coalesce(f->'role'->>'accountingBalanceType', '') IN ('debit', 'credit')
                                THEN coalesce(nullif(btrim(f->'role'->>'balanceGroup'), ''), 'default') || ':' || (f->'role'->>'accountingBalanceType')
                                ELSE coalesce(nullif(btrim(f->'role'->>'balanceGroup'), ''), 'default')
                           END = v_group
                LOOP
                    v_orphan_closes := v_orphan_closes || jsonb_build_array(jsonb_build_object('groupName', v_group, 'field', v_rec2.field_name));
                END LOOP;
            ELSIF v_open_count > 0 AND v_close_count = 0 THEN
                FOR v_rec2 IN
                    SELECT f->>'field' AS field_name
                      FROM jsonb_array_elements(coalesce(p_fields, '[]'::jsonb)) AS f
                     WHERE coalesce((f->'role'->>'balance')::boolean, false) = true
                       AND f->'role'->>'balanceType' = 'opening'
                       AND CASE WHEN coalesce(f->'role'->>'accountingBalanceType', '') IN ('debit', 'credit')
                                THEN coalesce(nullif(btrim(f->'role'->>'balanceGroup'), ''), 'default') || ':' || (f->'role'->>'accountingBalanceType')
                                ELSE coalesce(nullif(btrim(f->'role'->>'balanceGroup'), ''), 'default')
                           END = v_group
                LOOP
                    v_orphan_opens := v_orphan_opens || jsonb_build_array(jsonb_build_object('groupName', v_group, 'field', v_rec2.field_name));
                END LOOP;
            ELSE
                v_diags := v_diags || jsonb_build_array(jsonb_build_object(
                    'code', 'balance_pair_ambiguous',
                    'severity', 'error',
                    'field', coalesce(v_close_f, v_open_f, v_group),
                    'message', format('Balance group %L has ambiguous pairing (%s opening, %s closing)', v_group, v_open_count, v_close_count)
                ));
            END IF;
        END LOOP;

        -- Structural mismatch detection (B31): unpaired opening & unpaired closing in different balanceGroups
        v_pair_mis := least(jsonb_array_length(v_orphan_opens), jsonb_array_length(v_orphan_closes));
        FOR v_k IN 0 .. v_pair_mis - 1 LOOP
            v_op_item := v_orphan_opens->v_k;
            v_cl_item := v_orphan_closes->v_k;
            v_diags := v_diags || jsonb_build_array(jsonb_build_object(
                'code', 'balance_group_mismatch',
                'severity', 'error',
                'field', v_cl_item->>'field',
                'message', format('Balance field %L has mismatched balanceGroup %L (paired with %L in group %L)',
                                  v_cl_item->>'field', v_cl_item->>'groupName', v_op_item->>'field', v_op_item->>'groupName')
            ));
        END LOOP;
        FOR v_k IN v_pair_mis .. jsonb_array_length(v_orphan_closes) - 1 LOOP
            v_cl_item := v_orphan_closes->v_k;
            v_diags := v_diags || jsonb_build_array(jsonb_build_object(
                'code', 'balance_opening_missing',
                'severity', 'error',
                'field', v_cl_item->>'field',
                'message', format('Opening balance partner for %L (group %L) is missing from dataset', v_cl_item->>'field', v_cl_item->>'groupName')
            ));
        END LOOP;
        FOR v_k IN v_pair_mis .. jsonb_array_length(v_orphan_opens) - 1 LOOP
            v_op_item := v_orphan_opens->v_k;
            v_diags := v_diags || jsonb_build_array(jsonb_build_object(
                'code', 'balance_closing_missing',
                'severity', 'error',
                'field', v_op_item->>'field',
                'message', format('Closing balance partner for %L (group %L) is missing from dataset', v_op_item->>'field', v_op_item->>'groupName')
            ));
        END LOOP;
    END;

    -- 3. Period field validation & renumbering (B45, B46, R41, R44) — strictly metadata-driven (SKB-02)
    v_idx := 0;
    v_eff := 1;
    FOR v_rec IN
        SELECT
            f->>'field' AS field_name,
            coalesce(f->>'dataPath', f->>'field') AS data_path,
            (f->'role'->>'periodNumber')::numeric AS pnum,
            coalesce(nullif(f->'role'->>'periodType', ''), 'main') AS ptype,
            coalesce((f->'role'->>'required')::boolean, false) AS is_req,
            coalesce(v_period_grains->>(f->>'field'), nullif(f->'role'->>'periodGrain', ''), 'custom') AS grain
        FROM jsonb_array_elements(coalesce(p_fields, '[]'::jsonb)) AS f
        WHERE f->'role'->>'periodNumber' IS NOT NULL
        ORDER BY (f->'role'->>'periodNumber')::numeric ASC, f->>'field' ASC
    LOOP
        v_idx := v_idx + 1;
        IF v_rec.pnum <> trunc(v_rec.pnum) OR v_rec.pnum < 1 THEN
            v_num_valid := false;
            v_diags := v_diags || jsonb_build_array(jsonb_build_object(
                'code', 'period_numbering_invalid',
                'severity', 'error',
                'period', v_rec.field_name,
                'field', v_rec.field_name,
                'message', format('Period field %L has invalid periodNumber %s in dataset (must be positive integers starting at 1)', v_rec.field_name, v_rec.pnum)
            ));
        ELSIF v_rec.pnum::int = ANY(v_seen_nums) THEN
            v_num_valid := false;
            v_diags := v_diags || jsonb_build_array(jsonb_build_object(
                'code', 'period_numbering_invalid',
                'severity', 'error',
                'period', v_rec.field_name,
                'field', v_rec.field_name,
                'message', format('Duplicate periodNumber %s for period field %L in dataset', v_rec.pnum::int, v_rec.field_name)
            ));
        ELSE
            v_seen_nums := array_append(v_seen_nums, v_rec.pnum::int);
            IF v_num_valid AND v_rec.pnum::int <> v_idx THEN
                v_num_valid := false;
                v_diags := v_diags || jsonb_build_array(jsonb_build_object(
                    'code', 'period_numbering_invalid',
                    'severity', 'error',
                    'period', v_rec.field_name,
                    'field', v_rec.field_name,
                    'message', format('Period field %L has periodNumber %s in dataset (expected consecutive numbering starting at 1, missing %s)', v_rec.field_name, v_rec.pnum::int, v_idx)
                ));
            END IF;
        END IF;

        v_req := v_rec.is_req;
        v_kept := (v_req_periods IS NULL OR v_req_periods = 'null'::jsonb OR v_req OR EXISTS (
            SELECT 1 FROM jsonb_array_elements_text(v_req_periods) rp WHERE rp = v_rec.field_name
        ));
        v_periods := v_periods || jsonb_build_array(jsonb_build_object(
            'field', v_rec.field_name,
            'dataPath', v_rec.data_path,
            'originalNumber', v_rec.pnum::int,
            'effectiveNumber', CASE WHEN v_kept THEN v_eff ELSE 0 END,
            'periodType', v_rec.ptype,
            'grain', v_rec.grain,
            'required', v_req,
            'kept', v_kept
        ));
        IF v_kept THEN
            v_eff := v_eff + 1;
        END IF;
    END LOOP;

    -- B46: Inverted period nesting order (e.g. Month=1, Day=2)
    FOR v_rec IN
        WITH pf AS (
            SELECT
                p->>'field' AS field_name,
                (p->>'originalNumber')::int AS orig_num,
                p->>'grain' AS grain,
                a_skd_period_grain_rank(p->>'grain') AS rk
            FROM jsonb_array_elements(v_periods) p
        )
        SELECT a.field_name AS f_a, a.grain AS g_a, a.orig_num AS n_a,
               b.field_name AS f_b, b.grain AS g_b, b.orig_num AS n_b
          FROM pf a
          JOIN pf b ON a.orig_num < b.orig_num
         WHERE a.rk IS NOT NULL AND b.rk IS NOT NULL AND a.rk > b.rk
         ORDER BY a.orig_num, b.orig_num
    LOOP
        v_diags := v_diags || jsonb_build_array(jsonb_build_object(
            'code', 'period_nesting_inverted',
            'severity', 'error',
            'period', v_rec.f_a,
            'field', v_rec.f_a,
            'message', format('Inverted period nesting order: %L (%s, periodNumber=%s) is coarser than %L (%s, periodNumber=%s)',
                              v_rec.f_a, v_rec.g_a, v_rec.n_a, v_rec.f_b, v_rec.g_b, v_rec.n_b)
        ));
    END LOOP;

    -- 4. Required hidden fields (B28, B29, R28)
    IF v_sel_fields IS NOT NULL AND v_sel_fields <> 'null'::jsonb THEN
        FOR v_rec2 IN
            SELECT DISTINCT req_field FROM (
                SELECT unnest(v_dim_list) AS req_field
                UNION ALL
                SELECT p->>'openingField' FROM jsonb_array_elements(v_pairs) p
                UNION ALL
                SELECT p->>'closingField' FROM jsonb_array_elements(v_pairs) p
                UNION ALL
                SELECT p->>'turnoverField' FROM jsonb_array_elements(v_pairs) p WHERE p->>'turnoverField' IS NOT NULL
                UNION ALL
                SELECT pf->>'field' FROM jsonb_array_elements(v_periods) pf WHERE (pf->>'kept')::boolean = true
            ) all_req
            WHERE req_field IS NOT NULL
              AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements_text(v_sel_fields) s WHERE s = all_req.req_field)
            ORDER BY req_field
        LOOP
            v_hidden := v_hidden || to_jsonb(v_rec2.req_field);
        END LOOP;
    END IF;

    SELECT EXISTS (
        SELECT 1 FROM jsonb_array_elements(v_diags) d WHERE d->>'severity' = 'error'
    ) INTO v_has_error;

    RETURN jsonb_build_object(
        'ok', NOT v_has_error,
        'diagnostics', v_diags,
        'pairs', v_pairs,
        'accountingGroups', v_acc_groups,
        'periodFields', v_periods,
        'dimensionKeys', v_dims,
        'requiredHiddenFields', v_hidden
    );
END;
$$;
REVOKE ALL ON FUNCTION a_skd_validate_balance_roles(jsonb,jsonb) FROM PUBLIC, r1_runtime;

-- Resolves formula scope strictly by grouping field path (downward inheritance),
-- separate Overall scope, and universal ("*") fallback. Never matches structure node names.
CREATE OR REPLACE FUNCTION a_skd_resolve_balance_formula(
    p_formulas jsonb,
    p_data_path text,
    p_field_path_chain text[],
    p_is_overall boolean
)
RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE
    v_f jsonb;
    v_i int;
    v_prefix text;
    v_single text;
BEGIN
    IF p_is_overall THEN
        SELECT f INTO v_f
          FROM jsonb_array_elements(coalesce(p_formulas, '[]'::jsonb)) f
         WHERE f->>'dataPath' = p_data_path AND f->>'scopeKind' = 'overall'
         LIMIT 1;
        IF v_f IS NOT NULL THEN RETURN v_f; END IF;
        SELECT f INTO v_f
          FROM jsonb_array_elements(coalesce(p_formulas, '[]'::jsonb)) f
         WHERE f->>'dataPath' = p_data_path AND f->>'scopeKind' = 'universal'
         LIMIT 1;
        RETURN v_f;
    END IF;

    IF coalesce(cardinality(p_field_path_chain), 0) > 0 THEN
        FOR v_i IN REVERSE array_upper(p_field_path_chain, 1)..1 LOOP
            v_prefix := array_to_string(p_field_path_chain[1:v_i], '.');
            SELECT f INTO v_f
              FROM jsonb_array_elements(coalesce(p_formulas, '[]'::jsonb)) f
             WHERE f->>'dataPath' = p_data_path AND f->>'scopeKind' = 'field_path' AND f->>'scope' = v_prefix
             LIMIT 1;
            IF v_f IS NOT NULL THEN RETURN v_f; END IF;

            v_single := p_field_path_chain[v_i];
            SELECT f INTO v_f
              FROM jsonb_array_elements(coalesce(p_formulas, '[]'::jsonb)) f
             WHERE f->>'dataPath' = p_data_path AND f->>'scopeKind' = 'field_path' AND f->>'scope' = v_single
             LIMIT 1;
            IF v_f IS NOT NULL THEN RETURN v_f; END IF;
        END LOOP;
    END IF;

    SELECT f INTO v_f
      FROM jsonb_array_elements(coalesce(p_formulas, '[]'::jsonb)) f
     WHERE f->>'dataPath' = p_data_path AND f->>'scopeKind' = 'universal'
     LIMIT 1;
    RETURN v_f;
END;
$$;
REVOKE ALL ON FUNCTION a_skd_resolve_balance_formula(jsonb,text,text[],boolean) FROM PUBLIC, r1_runtime;

-- Evaluates a simple aggregate formula (Sum, Min, Max, Avg, Count, Count(Distinct ...))
-- over a JSONB array of per-key summary objects. Distinguishes decimal("0") from null.
CREATE OR REPLACE FUNCTION a_skd_eval_agg_formula(
    p_formula jsonb,
    p_summaries jsonb
)
RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE
    v_expr text;
    v_m text[];
    v_fn text;
    v_arg text;
    v_distinct boolean := false;
    v_num numeric;
    v_cnt bigint;
BEGIN
    IF p_formula IS NULL OR p_formula = 'null'::jsonb THEN
        RETURN a_skd_bal_typed_null();
    END IF;
    IF p_summaries IS NULL OR jsonb_array_length(p_summaries) = 0 THEN
        RETURN a_skd_bal_typed_null();
    END IF;

    IF jsonb_typeof(p_formula->'ast') = 'object' THEN
        RETURN a_skd_eval_agg(p_formula->'ast', p_summaries);
    END IF;
    v_expr := btrim(coalesce(p_formula->>'expression', ''));
    v_m := regexp_match(v_expr, '^(sum|min|max|avg|count|сумма|минимум|максимум|среднее|количество)\s*\(\s*(distinct\s+|различные\s+)?([^\s()]+)\s*\)$', 'i');
    IF v_m IS NULL THEN
        RETURN a_skd_bal_typed_null();
    END IF;

    v_fn := CASE lower(v_m[1])
        WHEN 'сумма' THEN 'sum'
        WHEN 'минимум' THEN 'min'
        WHEN 'максимум' THEN 'max'
        WHEN 'среднее' THEN 'avg'
        WHEN 'количество' THEN 'count'
        ELSE lower(v_m[1])
    END;
    v_distinct := (v_m[2] IS NOT NULL AND btrim(v_m[2]) <> '');
    v_arg := v_m[3];

    IF v_fn = 'count' THEN
        IF v_distinct THEN
            SELECT count(DISTINCT CASE
                WHEN r->v_arg->>'kind' IN ('decimal', 'integer') AND a_skd_bal_json_to_numeric(r->v_arg) IS NOT NULL
                    THEN 'num:' || CASE WHEN a_skd_bal_json_to_numeric(r->v_arg) = 0 THEN '0' ELSE trim_scale(a_skd_bal_json_to_numeric(r->v_arg))::text END
                ELSE coalesce(r->v_arg->>'kind', '') || ':' || coalesce(r->v_arg->>'raw', '')
            END)
              INTO v_cnt
              FROM jsonb_array_elements(p_summaries) r
             WHERE r->v_arg IS NOT NULL
               AND coalesce(r->v_arg->>'kind', 'null') <> 'null'
               AND r->v_arg->>'raw' IS NOT NULL;
        ELSE
            SELECT count(*)
              INTO v_cnt
              FROM jsonb_array_elements(p_summaries) r
             WHERE r->v_arg IS NOT NULL
               AND coalesce(r->v_arg->>'kind', 'null') <> 'null'
               AND r->v_arg->>'raw' IS NOT NULL;
        END IF;
        RETURN jsonb_build_object('kind', 'integer', 'raw', v_cnt);
    ELSIF v_fn = 'sum' THEN
        SELECT sum(a_skd_bal_json_to_numeric(r->v_arg))
          INTO v_num
          FROM jsonb_array_elements(p_summaries) r
         WHERE a_skd_bal_json_to_numeric(r->v_arg) IS NOT NULL;
        RETURN a_skd_typed_decimal(v_num);
    ELSIF v_fn = 'min' THEN
        SELECT min(a_skd_bal_json_to_numeric(r->v_arg))
          INTO v_num
          FROM jsonb_array_elements(p_summaries) r
         WHERE a_skd_bal_json_to_numeric(r->v_arg) IS NOT NULL;
        RETURN a_skd_typed_decimal(v_num);
    ELSIF v_fn = 'max' THEN
        SELECT max(a_skd_bal_json_to_numeric(r->v_arg))
          INTO v_num
          FROM jsonb_array_elements(p_summaries) r
         WHERE a_skd_bal_json_to_numeric(r->v_arg) IS NOT NULL;
        RETURN a_skd_typed_decimal(v_num);
    ELSIF v_fn = 'avg' THEN
        SELECT round(avg(a_skd_bal_json_to_numeric(r->v_arg)), 27)
          INTO v_num
          FROM jsonb_array_elements(p_summaries) r
         WHERE a_skd_bal_json_to_numeric(r->v_arg) IS NOT NULL;
        RETURN a_skd_typed_decimal(v_num);
    END IF;

    RETURN a_skd_bal_typed_null();
END;
$$;
REVOKE ALL ON FUNCTION a_skd_eval_agg_formula(jsonb,jsonb) FROM PUBLIC, r1_runtime;

-- SKB-13: Parse AccountTypeExpression value (0 = Active, 1 = Passive, 2 = ActivePassive)
CREATE OR REPLACE FUNCTION a_skd_parse_account_kind(p_val jsonb)
RETURNS int
LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE
    v_txt text;
BEGIN
    IF p_val IS NULL OR jsonb_typeof(p_val) = 'null' THEN RETURN 2; END IF;
    IF jsonb_typeof(p_val) = 'object' AND p_val ? 'raw' THEN
        IF p_val->>'kind' = 'null' OR jsonb_typeof(p_val->'raw') = 'null' THEN RETURN 2; END IF;
        v_txt := lower(btrim(p_val->>'raw'));
    ELSE
        v_txt := lower(btrim(p_val #>> '{}'));
    END IF;
    IF v_txt IN ('0', 'active', 'активный') THEN RETURN 0; END IF;
    IF v_txt IN ('1', 'passive', 'пассивный') THEN RETURN 1; END IF;
    RETURN 2;
END;
$$;
REVOKE ALL ON FUNCTION a_skd_parse_account_kind(jsonb) FROM PUBLIC, r1_runtime;

CREATE OR REPLACE FUNCTION a_skd_normalize_accounting_pair(
    p_dr numeric,
    p_cr numeric,
    p_kind int,
    OUT out_dr jsonb,
    OUT out_cr jsonb
)
LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE
    v_d numeric := coalesce(p_dr, 0);
    v_c numeric := coalesce(p_cr, 0);
    v_net numeric;
BEGIN
    IF p_dr IS NULL AND p_cr IS NULL THEN
        out_dr := a_skd_bal_typed_null();
        out_cr := a_skd_bal_typed_null();
        RETURN;
    END IF;
    IF p_kind = 0 THEN
        v_net := v_d - v_c;
        out_dr := CASE WHEN v_net = 0 AND p_dr IS NULL THEN a_skd_bal_typed_null() ELSE a_skd_typed_decimal(v_net) END;
        out_cr := a_skd_bal_typed_null();
        RETURN;
    ELSIF p_kind = 1 THEN
        v_net := v_c - v_d;
        out_dr := a_skd_bal_typed_null();
        out_cr := CASE WHEN v_net = 0 AND p_cr IS NULL THEN a_skd_bal_typed_null() ELSE a_skd_typed_decimal(v_net) END;
        RETURN;
    END IF;
    v_net := v_d - v_c;
    IF v_net > 0 THEN
        out_dr := a_skd_typed_decimal(v_net);
        out_cr := a_skd_bal_typed_null();
    ELSIF v_net < 0 THEN
        out_dr := a_skd_bal_typed_null();
        out_cr := a_skd_typed_decimal(-v_net);
    ELSE
        out_dr := a_skd_bal_typed_null();
        out_cr := a_skd_bal_typed_null();
    END IF;
END;
$$;
REVOKE ALL ON FUNCTION a_skd_normalize_accounting_pair(numeric,numeric,int) FROM PUBLIC, r1_runtime;

-- Helper: summarize a slice of timeline entries per dimension key (strictly chronological order).
DROP FUNCTION IF EXISTS a_skd_summarize_balance_slice(jsonb, jsonb, text[]) CASCADE;
DROP FUNCTION IF EXISTS a_skd_summarize_balance_slice(jsonb, jsonb, text[], jsonb) CASCADE;
CREATE OR REPLACE FUNCTION a_skd_summarize_balance_slice(
    p_entries jsonb,
    p_pairs jsonb,
    p_dim_keys text[],
    p_acc_groups jsonb DEFAULT '[]'::jsonb
)
RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE
    v_res jsonb := '[]'::jsonb;
    v_dk text;
    v_key_entries jsonb;
    v_first jsonb;
    v_last jsonb;
    v_summary jsonb;
    v_pair jsonb;
    v_ag jsonb;
    v_turn_f text;
    v_turn_sum numeric;
    v_df text;
    v_kind_expr text;
    v_acc_kind int;
    v_norm_dr jsonb;
    v_norm_cr jsonb;
BEGIN
    IF p_entries IS NULL OR jsonb_array_length(p_entries) = 0 THEN
        RETURN '[]'::jsonb;
    END IF;

    FOR v_dk IN
        SELECT DISTINCT e->>'dimKey'
          FROM jsonb_array_elements(p_entries) e
         ORDER BY e->>'dimKey'
    LOOP
        SELECT jsonb_agg(e ORDER BY e->>'periodKey' ASC)
          INTO v_key_entries
          FROM jsonb_array_elements(p_entries) e
         WHERE e->>'dimKey' = v_dk;

        v_first := v_key_entries->0;
        v_last := v_key_entries->(jsonb_array_length(v_key_entries) - 1);
        v_summary := '{}'::jsonb;

        IF p_dim_keys IS NOT NULL THEN
            FOREACH v_df IN ARRAY p_dim_keys LOOP
                v_summary := jsonb_set(v_summary, ARRAY[v_df], coalesce(v_first->'dims'->v_df, a_skd_bal_typed_null()));
            END LOOP;
        END IF;

        IF p_acc_groups IS NOT NULL AND jsonb_typeof(p_acc_groups) = 'array' THEN
            FOR v_ag IN SELECT jsonb_array_elements(p_acc_groups) LOOP
                v_kind_expr := nullif(v_ag->>'accountTypeExpression', '');
                IF v_kind_expr IS NOT NULL AND (v_first->'values') ? v_kind_expr THEN
                    v_summary := jsonb_set(v_summary, ARRAY[v_kind_expr], v_first->'values'->v_kind_expr);
                END IF;
            END LOOP;
        END IF;

        FOR v_pair IN SELECT jsonb_array_elements(p_pairs) LOOP
            v_summary := jsonb_set(
                v_summary,
                ARRAY[v_pair->>'openingField'],
                coalesce(v_first->'values'->(v_pair->>'openingField'), a_skd_bal_typed_null())
            );
            v_summary := jsonb_set(
                v_summary,
                ARRAY[v_pair->>'closingField'],
                coalesce(v_last->'values'->(v_pair->>'closingField'), a_skd_bal_typed_null())
            );
            v_turn_f := v_pair->>'turnoverField';
            IF v_turn_f IS NOT NULL THEN
                SELECT sum(a_skd_bal_json_to_numeric(e->'values'->v_turn_f))
                  INTO v_turn_sum
                  FROM jsonb_array_elements(v_key_entries) e
                 WHERE a_skd_bal_json_to_numeric(e->'values'->v_turn_f) IS NOT NULL;
                v_summary := jsonb_set(v_summary, ARRAY[v_turn_f], a_skd_typed_decimal(v_turn_sum));
            END IF;
        END LOOP;

        -- Timeline values contain only dimensions, period, pairs and additive flows.
        FOR v_turn_f IN SELECT k FROM jsonb_object_keys(v_first->'values') k
            WHERE NOT v_summary ? k AND NOT (v_first->'periodValues') ? k
        LOOP
            SELECT sum(a_skd_bal_json_to_numeric(e->'values'->v_turn_f))
              INTO v_turn_sum FROM jsonb_array_elements(v_key_entries) e;
            v_summary := v_summary || jsonb_build_object(v_turn_f,a_skd_typed_decimal(v_turn_sum));
        END LOOP;

        -- SKB-13: Normalize accounting opening & closing sides per key according to account kind
        IF p_acc_groups IS NOT NULL AND jsonb_typeof(p_acc_groups) = 'array' THEN
            FOR v_ag IN SELECT jsonb_array_elements(p_acc_groups) LOOP
                v_kind_expr := nullif(v_ag->>'accountTypeExpression', '');
                v_acc_kind := CASE WHEN v_kind_expr IS NOT NULL THEN a_skd_parse_account_kind(v_first->'values'->v_kind_expr) ELSE 2 END;
                IF nullif(v_ag->>'openingDebitField', '') IS NOT NULL AND nullif(v_ag->>'openingCreditField', '') IS NOT NULL THEN
                    SELECT r.out_dr, r.out_cr INTO v_norm_dr, v_norm_cr
                      FROM a_skd_normalize_accounting_pair(
                          a_skd_bal_json_to_numeric(v_summary->(v_ag->>'openingDebitField')),
                          a_skd_bal_json_to_numeric(v_summary->(v_ag->>'openingCreditField')),
                          v_acc_kind
                      ) r;
                    v_summary := jsonb_set(v_summary, ARRAY[v_ag->>'openingDebitField'], v_norm_dr);
                    v_summary := jsonb_set(v_summary, ARRAY[v_ag->>'openingCreditField'], v_norm_cr);
                END IF;
                IF nullif(v_ag->>'closingDebitField', '') IS NOT NULL AND nullif(v_ag->>'closingCreditField', '') IS NOT NULL THEN
                    SELECT r.out_dr, r.out_cr INTO v_norm_dr, v_norm_cr
                      FROM a_skd_normalize_accounting_pair(
                          a_skd_bal_json_to_numeric(v_summary->(v_ag->>'closingDebitField')),
                          a_skd_bal_json_to_numeric(v_summary->(v_ag->>'closingCreditField')),
                          v_acc_kind
                      ) r;
                    v_summary := jsonb_set(v_summary, ARRAY[v_ag->>'closingDebitField'], v_norm_dr);
                    v_summary := jsonb_set(v_summary, ARRAY[v_ag->>'closingCreditField'], v_norm_cr);
                END IF;
            END LOOP;
        END IF;

        v_res := v_res || jsonb_build_array(v_summary);
    END LOOP;

    RETURN v_res;
END;
$$;
REVOKE ALL ON FUNCTION a_skd_summarize_balance_slice(jsonb,jsonb,text[],jsonb) FROM PUBLIC, r1_runtime;

-- Helper: evaluate all resource formulas for a given slice & field path chain.
DROP FUNCTION IF EXISTS a_skd_eval_slice_formulas(jsonb, text[], jsonb, text[], boolean) CASCADE;
DROP FUNCTION IF EXISTS a_skd_eval_slice_formulas(jsonb, text[], jsonb, text[], boolean, jsonb) CASCADE;
DROP FUNCTION IF EXISTS a_skd_eval_slice_formulas(jsonb, text[], jsonb, text[], boolean, jsonb, jsonb) CASCADE;
CREATE OR REPLACE FUNCTION a_skd_eval_slice_formulas(
    p_formulas jsonb,
    p_resource_paths text[],
    p_summaries jsonb,
    p_field_path_chain text[],
    p_is_overall boolean,
    p_acc_groups jsonb DEFAULT '[]'::jsonb,
    p_node_meta jsonb DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE
    v_out jsonb := '{}'::jsonb;
    v_path text;
    v_formula jsonb;
    v_ag jsonb;
    v_acc_cnt int;
    v_kind_expr text;
    v_acc_kind int;
    v_expand boolean;
    v_norm_dr jsonb;
    v_norm_cr jsonb;
BEGIN
    IF p_resource_paths IS NULL THEN
        RETURN '{}'::jsonb;
    END IF;
    FOREACH v_path IN ARRAY p_resource_paths LOOP
        v_formula := a_skd_resolve_balance_formula(p_formulas, v_path, p_field_path_chain, p_is_overall);
        IF v_formula IS NULL OR p_summaries IS NULL OR jsonb_array_length(p_summaries) = 0 THEN
            v_out := jsonb_set(v_out, ARRAY[v_path], a_skd_bal_typed_null());
        ELSE
            v_out := jsonb_set(v_out, ARRAY[v_path], a_skd_eval_agg_formula(v_formula, p_summaries));
        END IF;
    END LOOP;

    -- SKB-13: Trial balance rollup by account:
    IF NOT p_is_overall AND p_summaries IS NOT NULL AND jsonb_array_length(p_summaries) > 0
       AND p_acc_groups IS NOT NULL AND jsonb_typeof(p_acc_groups) = 'array' THEN
        FOR v_ag IN SELECT jsonb_array_elements(p_acc_groups) LOOP
            v_acc_kind := NULL;
            IF p_node_meta IS NOT NULL AND jsonb_typeof(p_node_meta) = 'object' AND p_node_meta ? 'accountKind' THEN
                v_acc_kind := a_skd_parse_account_kind(p_node_meta->'accountKind');
            ELSE
                SELECT count(DISTINCT coalesce(s->(v_ag->>'accountField')->>'raw', ''))
                  INTO v_acc_cnt
                  FROM jsonb_array_elements(p_summaries) s;
                IF v_acc_cnt = 1 THEN
                    v_kind_expr := nullif(v_ag->>'accountTypeExpression', '');
                    v_acc_kind := CASE WHEN v_kind_expr IS NOT NULL THEN a_skd_parse_account_kind(p_summaries->0->v_kind_expr) ELSE 2 END;
                END IF;
            END IF;
            IF v_acc_kind IS NULL THEN CONTINUE; END IF;
            v_expand := CASE
                WHEN p_node_meta IS NOT NULL AND jsonb_typeof(p_node_meta) = 'object' AND p_node_meta ? 'expandBalance'
                    THEN coalesce((p_node_meta->>'expandBalance')::boolean, true)
                ELSE true
            END;
            IF v_acc_kind = 2 AND v_expand THEN CONTINUE; END IF;
            IF nullif(v_ag->>'openingDebitField', '') IS NOT NULL AND nullif(v_ag->>'openingCreditField', '') IS NOT NULL
               AND (v_out ? (v_ag->>'openingDebitField') OR v_out ? (v_ag->>'openingCreditField')) THEN
                SELECT r.out_dr, r.out_cr INTO v_norm_dr, v_norm_cr
                  FROM a_skd_normalize_accounting_pair(
                      a_skd_bal_json_to_numeric(v_out->(v_ag->>'openingDebitField')),
                      a_skd_bal_json_to_numeric(v_out->(v_ag->>'openingCreditField')),
                      v_acc_kind
                  ) r;
                IF v_out ? (v_ag->>'openingDebitField') THEN v_out := jsonb_set(v_out, ARRAY[v_ag->>'openingDebitField'], v_norm_dr); END IF;
                IF v_out ? (v_ag->>'openingCreditField') THEN v_out := jsonb_set(v_out, ARRAY[v_ag->>'openingCreditField'], v_norm_cr); END IF;
            END IF;
            IF nullif(v_ag->>'closingDebitField', '') IS NOT NULL AND nullif(v_ag->>'closingCreditField', '') IS NOT NULL
               AND (v_out ? (v_ag->>'closingDebitField') OR v_out ? (v_ag->>'closingCreditField')) THEN
                SELECT r.out_dr, r.out_cr INTO v_norm_dr, v_norm_cr
                  FROM a_skd_normalize_accounting_pair(
                      a_skd_bal_json_to_numeric(v_out->(v_ag->>'closingDebitField')),
                      a_skd_bal_json_to_numeric(v_out->(v_ag->>'closingCreditField')),
                      v_acc_kind
                  ) r;
                IF v_out ? (v_ag->>'closingDebitField') THEN v_out := jsonb_set(v_out, ARRAY[v_ag->>'closingDebitField'], v_norm_dr); END IF;
                IF v_out ? (v_ag->>'closingCreditField') THEN v_out := jsonb_set(v_out, ARRAY[v_ag->>'closingCreditField'], v_norm_cr); END IF;
            END IF;
        END LOOP;
    END IF;
    RETURN v_out;
END;
$$;
REVOKE ALL ON FUNCTION a_skd_eval_slice_formulas(jsonb,text[],jsonb,text[],boolean,jsonb,jsonb) FROM PUBLIC, r1_runtime;

-- Stable sorts, least significant first. Aggregate first so that an order by
-- a resource uses the value of this group or margin, never a sample detail.
CREATE OR REPLACE FUNCTION a_skd_sort_balance_items(items jsonb, display_order jsonb)
RETURNS jsonb LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE
    sort_key jsonb;
    descending boolean;
BEGIN
    FOR sort_key IN SELECT k FROM jsonb_array_elements(display_order) WITH ORDINALITY t(k,n) ORDER BY n DESC LOOP
        descending := coalesce(sort_key->>'dir','asc') = 'desc';
        WITH keyed AS (
            SELECT item,n,coalesce(item->'keys', '{}') || coalesce(item->'values',item->'totals') AS vals
            FROM jsonb_array_elements(items) WITH ORDINALITY t(item,n)
        ), typed AS (
            SELECT item,n,vals->(sort_key->>'field') AS val FROM keyed
        ), comparable AS (
            SELECT item,n,CASE WHEN val->>'kind' IN ('decimal','integer')
                THEN to_jsonb(a_skd_bal_json_to_numeric(val)) ELSE to_jsonb(val->>'raw') END AS k
            FROM typed
        )
        SELECT coalesce(jsonb_agg(item ORDER BY
            CASE WHEN descending THEN k END DESC NULLS LAST,
            CASE WHEN NOT descending THEN k END ASC NULLS FIRST, n),'[]')
          INTO items FROM comparable;
    END LOOP;
    RETURN items;
END;
$$;
REVOKE ALL ON FUNCTION a_skd_sort_balance_items(jsonb,jsonb) FROM PUBLIC, r1_runtime;

-- Helper: recursive hierarchy node builder for balance groups (SKB-13 Hierarchy / HierarchyOnly).
CREATE OR REPLACE FUNCTION a_skd_build_balance_hierarchy_nodes(
    p_entries jsonb,
    p_field text,
    p_group_type text,
    p_parents_map jsonb,
    p_parent_id text,
    p_group_levels jsonb,
    p_level_idx int,
    p_chain text[],
    p_pairs jsonb,
    p_dim_keys text[],
    p_formulas jsonb,
    p_resource_paths text[],
    p_display_order jsonb,
    p_acc_groups jsonb,
    p_depth int DEFAULT 0
)
RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE
    v_nodes jsonb := '[]'::jsonb;
    v_child_id text;
    v_child_ids text[];
    v_node_entries jsonb;
    v_direct_entries jsonb;
    v_has_sub boolean;
    v_is_folder boolean;
    v_summaries jsonb;
    v_vals jsonb;
    v_kobj jsonb;
    v_sub_children jsonb := '[]'::jsonb;
    v_next_children jsonb := '[]'::jsonb;
    v_meta jsonb;
BEGIN
    IF p_depth > 16 THEN RETURN '[]'::jsonb; END IF;
    -- Find all unique child IDs whose direct parent is p_parent_id along the ancestor chains of observed entries
    WITH RECURSIVE obs AS (
        SELECT DISTINCT coalesce(e->'values'->p_field->>'raw', '') AS node_id
          FROM jsonb_array_elements(p_entries) e
    ),
    anc(node_id, parent_id, depth) AS (
        SELECT o.node_id, nullif(p_parents_map->o.node_id->>'parent', ''), 0
          FROM obs o
        UNION
        SELECT a.parent_id, nullif(p_parents_map->a.parent_id->>'parent', ''), a.depth + 1
          FROM anc a
         WHERE a.parent_id IS NOT NULL AND a.depth < 16
    )
    SELECT coalesce(array_agg(DISTINCT node_id ORDER BY node_id), ARRAY[]::text[])
      INTO v_child_ids
      FROM anc
     WHERE parent_id IS NOT DISTINCT FROM p_parent_id;

    FOREACH v_child_id IN ARRAY v_child_ids LOOP
        -- Collect all entries whose ancestor chain contains v_child_id
        WITH RECURSIVE entry_anc(ord, e, cur_id, depth) AS (
            SELECT ord, e, coalesce(e->'values'->p_field->>'raw', ''), 0
              FROM jsonb_array_elements(p_entries) WITH ORDINALITY t(e, ord)
            UNION ALL
            SELECT ea.ord, ea.e, nullif(p_parents_map->ea.cur_id->>'parent', ''), ea.depth + 1
              FROM entry_anc ea
             WHERE ea.cur_id IS NOT NULL AND ea.depth < 16 AND ea.cur_id <> v_child_id
        )
        SELECT coalesce(jsonb_agg(e ORDER BY e->>'periodKey' ASC, e->>'dimKey' ASC), '[]'::jsonb)
          INTO v_node_entries
          FROM entry_anc
         WHERE cur_id = v_child_id;

        IF jsonb_array_length(v_node_entries) = 0 THEN CONTINUE; END IF;

        -- Check if v_child_id has any hierarchy children among observed chains
        WITH RECURSIVE obs AS (
            SELECT DISTINCT coalesce(e->'values'->p_field->>'raw', '') AS node_id
              FROM jsonb_array_elements(v_node_entries) e
        ),
        anc(node_id, parent_id, depth) AS (
            SELECT o.node_id, nullif(p_parents_map->o.node_id->>'parent', ''), 0 FROM obs o
            UNION
            SELECT a.parent_id, nullif(p_parents_map->a.parent_id->>'parent', ''), a.depth + 1
              FROM anc a WHERE a.parent_id IS NOT NULL AND a.depth < 16
        )
        SELECT EXISTS (SELECT 1 FROM anc WHERE parent_id = v_child_id) INTO v_has_sub;

        v_meta := coalesce(p_parents_map->v_child_id, '{}'::jsonb);
        v_is_folder := v_has_sub OR coalesce((v_meta->>'isFolder')::boolean, false);
        IF p_group_type = 'hierarchy_only' AND NOT v_is_folder THEN CONTINUE; END IF;

        v_summaries := a_skd_summarize_balance_slice(v_node_entries, p_pairs, p_dim_keys, p_acc_groups);
        v_vals := a_skd_eval_slice_formulas(p_formulas, p_resource_paths, v_summaries, p_chain, false, p_acc_groups, v_meta);

        v_kobj := jsonb_build_object(
            p_field,
            jsonb_build_object('kind', 'string', 'raw', v_child_id)
            || CASE WHEN nullif(v_meta->>'title', '') IS NOT NULL THEN jsonb_build_object('presentation', v_meta->>'title') ELSE '{}'::jsonb END
        );

        IF NOT a_skd_row_matches_filters(v_kobj || v_vals,
            coalesce(p_group_levels->p_level_idx->'conditions','[]'::jsonb)) THEN CONTINUE; END IF;
        IF v_has_sub THEN
            v_sub_children := a_skd_build_balance_hierarchy_nodes(
                v_node_entries, p_field, p_group_type, p_parents_map, v_child_id,
                p_group_levels, p_level_idx, p_chain, p_pairs, p_dim_keys,
                p_formulas, p_resource_paths, p_display_order, p_acc_groups, p_depth + 1
            );
        ELSE
            v_sub_children := '[]'::jsonb;
        END IF;
        v_direct_entries := '[]'::jsonb;
        IF p_group_type = 'hierarchy' THEN
            SELECT coalesce(jsonb_agg(e ORDER BY e->>'periodKey' ASC, e->>'dimKey' ASC), '[]'::jsonb)
              INTO v_direct_entries
              FROM jsonb_array_elements(v_node_entries) e
             WHERE coalesce(e->'values'->p_field->>'raw', '') = v_child_id;
            v_next_children := a_skd_build_balance_groups(
                v_direct_entries, p_group_levels, p_level_idx + 1, p_chain,
                p_pairs, p_dim_keys, p_formulas, p_resource_paths, p_display_order, p_acc_groups
            );
        ELSE
            v_next_children := '[]'::jsonb;
        END IF;

        v_nodes := v_nodes || jsonb_build_array(jsonb_build_object(
            'fieldPath', jsonb_build_array(p_field),
            'keys', v_kobj,
            'keyString', a_skd_bal_struct_key(v_kobj, ARRAY[p_field])::text,
            'isHierarchy', v_is_folder,
            'values', v_vals,
            'perKeySummaries', v_summaries,
            'leaf', jsonb_array_length(v_direct_entries) > 0 AND p_level_idx + 1 = jsonb_array_length(p_group_levels),
            'children', v_sub_children || v_next_children
        ));
    END LOOP;

    RETURN a_skd_sort_balance_items(v_nodes, p_display_order);
END;
$$;
REVOKE ALL ON FUNCTION a_skd_build_balance_hierarchy_nodes(jsonb,text,text,jsonb,text,jsonb,int,text[],jsonb,text[],jsonb,text[],jsonb,jsonb,int) FROM PUBLIC, r1_runtime;

-- Helper: build recursive group hierarchy respecting displayOrder ONLY on output ordering.
DROP FUNCTION IF EXISTS a_skd_build_balance_groups(jsonb, jsonb, int, text[], jsonb, text[], jsonb, text[], jsonb) CASCADE;
DROP FUNCTION IF EXISTS a_skd_build_balance_groups(jsonb, jsonb, int, text[], jsonb, text[], jsonb, text[], jsonb, jsonb) CASCADE;
CREATE OR REPLACE FUNCTION a_skd_build_balance_groups(
    p_entries jsonb,
    p_group_levels jsonb,
    p_level_idx int,
    p_ancestor_fields text[],
    p_pairs jsonb,
    p_dim_keys text[],
    p_formulas jsonb,
    p_resource_paths text[],
    p_display_order jsonb,
    p_acc_groups jsonb DEFAULT '[]'::jsonb
)
RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE
    v_level jsonb;
    v_level_fields text[];
    v_chain text[];
    v_nodes jsonb := '[]'::jsonb;
    v_rec record;
    v_summaries jsonb;
    v_vals jsonb;
    v_children jsonb;
    v_gtype text;
BEGIN
    IF p_group_levels IS NULL OR p_level_idx >= jsonb_array_length(p_group_levels) THEN
        RETURN '[]'::jsonb;
    END IF;

    v_level := p_group_levels->p_level_idx;
    SELECT array_agg(x) INTO v_level_fields FROM jsonb_array_elements_text(v_level->'fields') x;
    v_chain := coalesce(p_ancestor_fields, ARRAY[]::text[]) || coalesce(v_level_fields, ARRAY[]::text[]);
    v_gtype := coalesce(v_level->>'groupType', 'items');

    IF v_gtype IN ('hierarchy', 'hierarchy_only') AND cardinality(v_level_fields) = 1
       AND jsonb_typeof(v_level->'hierarchyParents') = 'object' THEN
        RETURN a_skd_build_balance_hierarchy_nodes(
            p_entries, v_level_fields[1], v_gtype, v_level->'hierarchyParents', NULL,
            p_group_levels, p_level_idx, v_chain, p_pairs, p_dim_keys,
            p_formulas, p_resource_paths, p_display_order, p_acc_groups, 0
        );
    END IF;

    FOR v_rec IN
        WITH keyed AS (
            SELECT
                e,
                a_skd_bal_struct_key(e->'values', v_level_fields) AS kjson,
                (SELECT jsonb_object_agg(f, coalesce(e->'values'->f, a_skd_bal_typed_null()))
                   FROM unnest(v_level_fields) f) AS kobj
              FROM jsonb_array_elements(p_entries) e
        )
        SELECT kjson::text AS ks,
               (array_agg(kobj))[1] AS keys_obj,
               jsonb_agg(e ORDER BY e->>'periodKey' ASC, e->>'dimKey' ASC) AS grp_entries
          FROM keyed
         GROUP BY kjson ORDER BY kjson::text
    LOOP
        v_summaries := a_skd_summarize_balance_slice(v_rec.grp_entries, p_pairs, p_dim_keys, p_acc_groups);
        v_vals := a_skd_eval_slice_formulas(p_formulas, p_resource_paths, v_summaries, v_chain, false, p_acc_groups);
        -- Evaluate after resolving the level formula. A child predicate must
        -- never remove rows from its parent's opening/closing state.
        IF v_level ? 'conditions' THEN
            IF NOT a_skd_row_matches_filters(v_rec.keys_obj || v_vals, v_level->'conditions') THEN CONTINUE; END IF;
        END IF;
        v_children := a_skd_build_balance_groups(
            v_rec.grp_entries, p_group_levels, p_level_idx + 1, v_chain,
            p_pairs, p_dim_keys, p_formulas, p_resource_paths, p_display_order, p_acc_groups
        );
        v_nodes := v_nodes || jsonb_build_array(jsonb_build_object(
            'fieldPath', to_jsonb(v_level_fields),
            'keys', v_rec.keys_obj,
            'keyString', v_rec.ks,
            'values', v_vals,
            'perKeySummaries', v_summaries,
            'leaf', p_level_idx + 1 = jsonb_array_length(p_group_levels),
            'children', v_children
        ));
    END LOOP;

    RETURN a_skd_sort_balance_items(v_nodes,p_display_order);
END;
$$;
REVOKE ALL ON FUNCTION a_skd_build_balance_groups(jsonb,jsonb,int,text[],jsonb,text[],jsonb,text[],jsonb,jsonb) FROM PUBLIC, r1_runtime;

-- Candidate dates for a day axis. A condition on another field can be true
-- on any day, even when negated. Push NOT down to the leaves so mixed groups
-- never exclude a possible date. The original predicate still decides each row.
CREATE OR REPLACE FUNCTION a_skd_candidate_days(item jsonb, axis text, negated boolean DEFAULT false)
RETURNS datemultirange LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE
    all_days constant datemultirange := datemultirange(daterange(NULL,NULL));
    op text := item->>'op';
    logic text := coalesce(item->>'logic','and');
    child jsonb;
    days datemultirange;
    part datemultirange;
    d date;
BEGIN
    IF item->>'kind'='group' THEN
        FOR child IN SELECT value FROM jsonb_array_elements(item->'items')
                      WHERE coalesce((value->>'use')::boolean,true) LOOP
            part := a_skd_candidate_days(child,axis,negated <> (logic='not'));
            days := CASE WHEN days IS NULL THEN part
                         WHEN (logic='and') <> negated THEN days * part ELSE days + part END;
        END LOOP;
        RETURN coalesce(days,CASE WHEN negated THEN '{}'::datemultirange ELSE all_days END);
    END IF;
    IF item->>'field' IS DISTINCT FROM axis THEN RETURN all_days; END IF;
    IF op IN ('in','not_in') THEN
        SELECT coalesce(range_agg(daterange(day_key,day_key,'[]')),'{}') INTO days
          FROM (SELECT (a_skd_unwrap_value(value)#>>'{}')::date AS day_key
                  FROM jsonb_array_elements(item->'value')) dates;
    ELSIF op IN ('is_null','is_not_null') THEN
        days := CASE WHEN op='is_null' THEN '{}'::datemultirange ELSE all_days END;
    ELSE
        -- A transferred day window uses inclusive/exclusive midnight timestamps.
        d := (a_skd_unwrap_value(item->'value')#>>'{}')::date;
        days := datemultirange(CASE op
            WHEN 'ge' THEN daterange(d,NULL,'[)')
            WHEN 'gt' THEN daterange(d,NULL,'()')
            WHEN 'lt' THEN daterange(NULL,d,'()')
            WHEN 'le' THEN daterange(NULL,d,'(]')
            ELSE daterange(d,d,'[]') END);
    END IF;
    RETURN CASE WHEN negated <> (op IN ('ne','not_in')) THEN all_days - days ELSE days END;
END $$;
REVOKE ALL ON FUNCTION a_skd_candidate_days(jsonb,text,boolean) FROM PUBLIC, r1_runtime;

-- Main PG 18 balance & periodization engine mirroring computeBalance$ in balance-engine.ts.
-- Independent flows are source columns, never a difference of balances.
CREATE OR REPLACE FUNCTION a_skd_balance_flow_fields(spec jsonb)
RETURNS text[] LANGUAGE sql IMMUTABLE AS $$
    SELECT ARRAY(
        SELECT value FROM jsonb_each_text(spec->'validationOptions'->'turnoverFieldMap')
        UNION
        SELECT d->>'field' FROM jsonb_array_elements(spec->'fields') d
         WHERE coalesce((d#>>'{role,turnover}')::boolean, false) = true
            OR d#>>'{role,balanceType}' = 'turnover'
        UNION
        SELECT d->>'field' FROM jsonb_array_elements(spec->'fields') d
          JOIN jsonb_array_elements(spec->'formulas') f
            ON (f#>>'{ast,kind}'='agg' AND f#>>'{ast,fn}'='sum' AND f#>>'{ast,arg,kind}'='field' AND f#>>'{ast,arg,path}'=d->>'field')
            OR (jsonb_typeof(f->'ast') IS DISTINCT FROM 'object' AND (regexp_match(btrim(coalesce(f->>'expression','')), '^(?:sum|сумма)\s*\(\s*([^\s()]+)\s*\)$', 'i'))[1] = d->>'field')
         WHERE NOT coalesce((d#>>'{role,balance}')::boolean,false)
           AND NOT coalesce((d#>>'{role,dimension}')::boolean,false)
           AND d#>>'{role,periodNumber}' IS NULL
    )
$$;
REVOKE ALL ON FUNCTION a_skd_balance_flow_fields(jsonb) FROM PUBLIC, r1_runtime;

-- Uses LATERAL neighbor lookups (NO IGNORE NULLS!).
CREATE OR REPLACE FUNCTION a_skd_compute_balance_stream(p_spec jsonb)
RETURNS jsonb
LANGUAGE plpgsql VOLATILE AS $$
DECLARE
    v_fields jsonb := coalesce(p_spec->'fields', '[]'::jsonb);
    v_rows jsonb := coalesce(p_spec->'rows', '[]'::jsonb);
    v_boundary_rows jsonb := coalesce(p_spec->'boundaryRows', '[]'::jsonb);
    v_formulas jsonb := coalesce(p_spec->'formulas', '[]'::jsonb);
    v_group_levels jsonb := coalesce(p_spec->'groupLevels', '[]'::jsonb);
    v_pivot_spec jsonb := p_spec->'pivot';
    v_calendar jsonb := p_spec->'calendarAddition';
    v_display_order jsonb := coalesce(p_spec->'displayOrder', '[]'::jsonb);
    v_val_opts jsonb := coalesce(p_spec->'validationOptions', '{}'::jsonb);
    v_source_kind text := coalesce(p_spec->>'sourceKind', 'ledger_dataset');
    v_boundary_mode text := coalesce(p_spec->>'boundaryMode', 'movements');
    v_enforce_cont boolean := coalesce((v_val_opts->>'enforceContinuity')::boolean, false);
    v_preserve_exact boolean;
    v_validation jsonb;
    v_diags jsonb;
    v_pairs jsonb;
    v_acc_groups jsonb := '[]'::jsonb;
    v_acc_type_fields text[] := ARRAY[]::text[];
    v_dim_keys text[];
    v_period_fields text[];
    v_resource_paths text[];
    v_effective_rows jsonb;
    v_observed_keys text[];
    v_calendar_periods text[];
    v_selection jsonb := p_spec->'daySelection';
    v_days datemultirange;
    -- Exclusive horizon of the root key set. An unbounded root can still
    -- have a finite child. No keys or source values survive a new query.
    v_key_end date := (p_spec->>'keyEnd')::date;
    v_flows text[];
    v_flow text;
    v_blank_flows jsonb;
    v_timeline jsonb := '[]'::jsonb;
    v_groups jsonb := '[]'::jsonb;
    v_admitted jsonb := '[]';
    v_candidate jsonb;
    v_axis_level jsonb;
    v_axis text;
    v_conditions jsonb;
    v_top_fields text[];
    v_overall_summaries jsonb := '[]'::jsonb;
    v_overall jsonb := '{}'::jsonb;
    v_pivot jsonb := NULL;
    v_has_error boolean;
    v_cal_grain text;
    v_cal_begin date;
    v_cal_end date;
    v_cal_interval interval;
    v_rec record;
    v_pair jsonb;
    v_pf text;
    v_dk text;
    v_pk text;
    v_row_vals jsonb;
    v_dims jsonb;
    v_pvals jsonb;
    v_open_v numeric;
    v_close_v numeric;
    v_turn_v numeric;
    v_next_row record;
    v_last_row record;
    v_obs_bucket record;
    v_is_padded boolean;
    v_row_fields text[];
    v_col_fields text[];
    v_row_headers jsonb := '[]'::jsonb;
    v_col_headers jsonb := '[]'::jsonb;
    v_cells jsonb := '[]'::jsonb;
    v_rh jsonb;
    v_ch jsonb;
    v_slice jsonb;
    v_slice_sum jsonb;
    v_empty_overall jsonb := '{}'::jsonb;
BEGIN
    -- Step 1: Validate roles & periods FIRST (never silently degrade to plain Sum!)
    v_validation := a_skd_validate_balance_roles(v_fields, v_val_opts);
    v_diags := coalesce(v_validation->'diagnostics', '[]'::jsonb);

    SELECT coalesce(array_agg(DISTINCT f->>'dataPath'), ARRAY[]::text[])
      INTO v_resource_paths
      FROM jsonb_array_elements(v_formulas) f
     WHERE f->>'dataPath' IS NOT NULL;

    IF NOT coalesce((v_validation->>'ok')::boolean, false) THEN
        RETURN jsonb_build_object(
            'ok', false,
            'diagnostics', v_diags,
            'validation', v_validation,
            'observedKeys', '[]'::jsonb,
            'calendarPeriods', '[]'::jsonb,
            'admittedFilters', '[]'::jsonb,
            'timelineRows', '[]'::jsonb,
            'groups', '[]'::jsonb,
            'pivot', NULL,
            'overall', '{}'::jsonb
        );
    END IF;

    v_pairs := v_validation->'pairs';
    v_acc_groups := coalesce(v_validation->'accountingGroups', '[]'::jsonb);
    SELECT coalesce(array_agg(DISTINCT nullif(btrim(ag->>'accountTypeExpression'), '')), ARRAY[]::text[])
      INTO v_acc_type_fields
      FROM jsonb_array_elements(v_acc_groups) ag
     WHERE nullif(btrim(ag->>'accountTypeExpression'), '') IS NOT NULL;
    SELECT ARRAY(SELECT f FROM unnest(a_skd_balance_flow_fields(p_spec)) f
        WHERE NOT EXISTS (SELECT FROM jsonb_array_elements(v_pairs) p WHERE p->>'turnoverField'=f))
      INTO v_flows;
    SELECT coalesce(jsonb_object_agg(f,a_skd_bal_typed_null()),'{}') INTO v_blank_flows FROM unnest(v_flows) f;
    SELECT coalesce(array_agg(x), ARRAY[]::text[]) INTO v_dim_keys
      FROM jsonb_array_elements_text(v_validation->'dimensionKeys') x;
    -- Temporal order: coarsest period level -> finest period level
    SELECT coalesce(array_agg(p->>'field' ORDER BY (p->>'effectiveNumber')::int DESC), ARRAY[]::text[])
      INTO v_period_fields
      FROM jsonb_array_elements(v_validation->'periodFields') p
     WHERE (p->>'kept')::boolean = true;

    v_preserve_exact := CASE
        WHEN v_calendar IS NOT NULL AND v_calendar ? 'preserveExactBoundaries'
            THEN (v_calendar->>'preserveExactBoundaries')::boolean
        ELSE (v_source_kind = 'register_balance_and_turnovers')
    END;

    -- Combine movements + optional boundary rows
    IF v_boundary_mode = 'movements_and_boundaries' AND jsonb_array_length(v_boundary_rows) > 0 THEN
        v_effective_rows := v_rows || v_boundary_rows;
    ELSE
        v_effective_rows := v_rows;
    END IF;

    -- R24: Empty source -> do NOT fabricate warehouses or calendar rows!
    IF jsonb_array_length(v_effective_rows) = 0 THEN
        IF v_resource_paths IS NOT NULL THEN
            FOREACH v_pf IN ARRAY v_resource_paths LOOP
                v_empty_overall := jsonb_set(v_empty_overall, ARRAY[v_pf], a_skd_bal_typed_null());
            END LOOP;
        END IF;
        RETURN jsonb_build_object(
            'ok', true,
            'diagnostics', v_diags,
            'validation', v_validation,
            'observedKeys', '[]'::jsonb,
            'calendarPeriods', '[]'::jsonb,
            'admittedFilters', '[]'::jsonb,
            'timelineRows', '[]'::jsonb,
            'groups', '[]'::jsonb,
            'pivot', NULL,
            'overall', v_empty_overall
        );
    END IF;

    -- Stage observed rows in transaction-local temp tables (dropped cleanly at exit)
    CREATE TEMP TABLE IF NOT EXISTS _skd_bal_raw (
        seq int,
        dim_key text,
        dims jsonb,
        period_key text,
        period_vals jsonb,
        exact_ts text,
        vals jsonb
    ) ON COMMIT DROP;
    TRUNCATE _skd_bal_raw;

    CREATE TEMP TABLE IF NOT EXISTS _skd_bal_bucket (
        dim_key text,
        dims jsonb,
        period_key text,
        period_vals jsonb,
        pair_states jsonb, flows jsonb,
        PRIMARY KEY (dim_key, period_key)
    ) ON COMMIT DROP;
    TRUNCATE _skd_bal_bucket;

    INSERT INTO _skd_bal_raw(seq, dim_key, dims, period_key, period_vals, exact_ts, vals)
    SELECT
        r.ord::int,
        a_skd_bal_struct_key(coalesce(r.obj->'values', '{}'::jsonb), v_dim_keys)::text,
        coalesce((SELECT jsonb_object_agg(dk, coalesce(r.obj->'values'->dk, a_skd_bal_typed_null()))
                    FROM unnest(v_dim_keys) dk), '{}'::jsonb),
        pk_calc.pk,
        CASE
            WHEN NOT v_preserve_exact AND v_calendar IS NOT NULL AND cardinality(v_period_fields) = 1
                THEN jsonb_build_object(v_period_fields[1], jsonb_build_object('kind', 'date', 'raw', pk_calc.pk))
            ELSE coalesce((SELECT jsonb_object_agg(pf, coalesce(r.obj->'values'->pf, a_skd_bal_typed_null()))
                             FROM unnest(v_period_fields) pf), '{}'::jsonb)
        END,
        nullif(r.obj->>'exactTimestamp', ''),
        coalesce(r.obj->'values', '{}'::jsonb)
    FROM jsonb_array_elements(v_effective_rows) WITH ORDINALITY AS r(obj, ord)
    CROSS JOIN LATERAL (
        SELECT CASE
            WHEN v_preserve_exact AND nullif(r.obj->>'exactTimestamp', '') IS NOT NULL THEN
                CASE WHEN cardinality(v_period_fields) = 1 THEN r.obj->>'exactTimestamp'
                     ELSE coalesce((SELECT string_agg(coalesce(r.obj->'values'->pf->>'raw', ''), '/' ORDER BY pord)
                                      FROM unnest(v_period_fields) WITH ORDINALITY p(pf, pord)), '') || '|' || (r.obj->>'exactTimestamp')
                END
            WHEN NOT v_preserve_exact AND v_calendar IS NOT NULL AND cardinality(v_period_fields) = 1
                 AND coalesce(r.obj->'values'->v_period_fields[1]->>'raw', '') ~ '^\d{4}-\d{2}-\d{2}' THEN
                to_char(a_skd_align_period_date(substring(r.obj->'values'->v_period_fields[1]->>'raw' FROM '^(\d{4}-\d{2}-\d{2})')::date, coalesce(v_calendar->>'grain', 'day')), 'YYYY-MM-DD')
            ELSE coalesce((SELECT string_agg(coalesce(r.obj->'values'->pf->>'raw', ''), '/' ORDER BY pord)
                             FROM unnest(v_period_fields) WITH ORDINALITY p(pf, pord)), '')
        END AS pk
    ) pk_calc;

    -- SKAZ-04: Verify every explicitly assigned turnover field exists in EVERY admitted row before computing buckets!
    FOR v_pair IN SELECT jsonb_array_elements(v_pairs) LOOP
        v_turn_v := NULL;
        IF nullif(v_pair->>'turnoverField', '') IS NOT NULL THEN
            IF NOT coalesce((SELECT bool_and(vals ? (v_pair->>'turnoverField')) FROM _skd_bal_raw), true) THEN
                v_diags := v_diags || jsonb_build_array(jsonb_build_object(
                    'code', 'missing_turnover_field',
                    'severity', 'error',
                    'field', v_pair->>'turnoverField',
                    'message', format('Explicitly assigned turnover field %L (group %L) is missing in one or more admitted rows', v_pair->>'turnoverField', v_pair->>'groupName')
                ));
                RETURN jsonb_build_object(
                    'ok', false,
                    'diagnostics', v_diags,
                    'validation', v_validation,
                    'observedKeys', '[]'::jsonb,
                    'calendarPeriods', '[]'::jsonb,
                    'admittedFilters', '[]'::jsonb,
                    'timelineRows', '[]'::jsonb,
                    'groups', '[]'::jsonb,
                    'pivot', NULL,
                    'overall', '{}'::jsonb
                );
            END IF;
        END IF;
    END LOOP;

    -- Continuity checks (B40 duplicate key, B39 gap) when enforceContinuity = true
    IF v_enforce_cont THEN
        FOR v_rec IN
            SELECT dim_key, period_key, count(*) AS cnt
              FROM _skd_bal_raw
             GROUP BY dim_key, period_key
            HAVING count(*) > 1
             ORDER BY dim_key, period_key
        LOOP
            v_diags := v_diags || jsonb_build_array(jsonb_build_object(
                'code', 'balance_duplicate_key',
                'severity', 'error',
                'period', v_rec.period_key,
                'message', format('Duplicate already-aggregated balance key (%s, %s) detected', v_rec.period_key, v_rec.dim_key)
            ));
        END LOOP;

        FOR v_pair IN SELECT jsonb_array_elements(v_pairs) LOOP
            FOR v_rec IN
                WITH ordered AS (
                    SELECT
                        dim_key,
                        period_key,
                        a_skd_bal_json_to_numeric(vals->(v_pair->>'openingField')) AS open_n,
                        lag(a_skd_bal_json_to_numeric(vals->(v_pair->>'closingField')))
                            OVER (PARTITION BY dim_key ORDER BY period_key ASC, seq ASC) AS prev_close_n
                      FROM _skd_bal_raw
                )
                SELECT dim_key, period_key, prev_close_n, open_n
                  FROM ordered
                 WHERE prev_close_n IS NOT NULL AND open_n IS NOT NULL AND prev_close_n <> open_n
                 ORDER BY dim_key, period_key
            LOOP
                v_diags := v_diags || jsonb_build_array(jsonb_build_object(
                    'code', 'balance_continuity_gap',
                    'severity', 'error',
                    'field', v_pair->>'closingField',
                    'message', format('Continuity gap for key (%s) in pair %L: previous closing %s !== next opening %s',
                                      v_rec.dim_key, v_pair->>'groupName', trim_scale(v_rec.prev_close_n), trim_scale(v_rec.open_n))
                ));
            END LOOP;
        END LOOP;

        SELECT EXISTS (
            SELECT 1 FROM jsonb_array_elements(v_diags) d WHERE d->>'severity' = 'error'
        ) INTO v_has_error;
        IF v_has_error THEN
            RETURN jsonb_build_object(
                'ok', false,
                'diagnostics', v_diags,
                'validation', v_validation,
                'observedKeys', '[]'::jsonb,
                'calendarPeriods', '[]'::jsonb,
                'timelineRows', '[]'::jsonb,
                'groups', '[]'::jsonb,
                'pivot', NULL,
                'overall', '{}'::jsonb
            );
        END IF;
    END IF;

    -- Collapse rows sharing the same (dim_key, period_key) bucket in chronological order
    FOR v_dk, v_pk IN
        SELECT DISTINCT dim_key, period_key FROM _skd_bal_raw ORDER BY dim_key, period_key
    LOOP
        DECLARE
            v_b_dims jsonb;
            v_b_pvals jsonb;
            v_b_states jsonb := '{}'::jsonb;
            v_b_flows jsonb := '{}'::jsonb;
            v_turn_f text;
            v_open_first numeric;
            v_close_last numeric;
            v_turn_agg numeric;
            v_first_set boolean;
            v_r record;
        BEGIN
            SELECT dims, period_vals INTO v_b_dims, v_b_pvals
              FROM _skd_bal_raw
             WHERE dim_key = v_dk AND period_key = v_pk
             ORDER BY seq ASC
             LIMIT 1;

            FOR v_pair IN SELECT jsonb_array_elements(v_pairs) LOOP
                v_turn_f := v_pair->>'turnoverField';
                v_first_set := false;
                v_open_first := NULL;
                v_close_last := NULL;
                v_turn_agg := NULL;

                FOR v_r IN
                    SELECT vals FROM _skd_bal_raw
                     WHERE dim_key = v_dk AND period_key = v_pk
                     ORDER BY
                         coalesce(vals->v_period_fields[1]->>'raw', '') ASC,
                         coalesce(exact_ts, '') ASC,
                         seq ASC
                LOOP
                    v_open_v := a_skd_bal_json_to_numeric(v_r.vals->(v_pair->>'openingField'));
                    v_close_v := a_skd_bal_json_to_numeric(v_r.vals->(v_pair->>'closingField'));
                    IF v_turn_f IS NOT NULL AND (v_r.vals ? v_turn_f) THEN
                        v_turn_v := a_skd_bal_json_to_numeric(v_r.vals->v_turn_f);
                    ELSIF v_open_v IS NOT NULL AND v_close_v IS NOT NULL THEN
                        v_turn_v := v_close_v - v_open_v;
                    ELSE
                        v_turn_v := NULL;
                    END IF;

                    IF NOT v_first_set THEN
                        v_open_first := v_open_v;
                        v_first_set := true;
                    END IF;
                    v_close_last := v_close_v;
                    IF v_turn_v IS NOT NULL THEN
                        v_turn_agg := coalesce(v_turn_agg, 0) + v_turn_v;
                    END IF;
                END LOOP;

                v_b_states := jsonb_set(v_b_states, ARRAY[v_pair->>'groupName'], jsonb_build_object(
                    'opening', a_skd_typed_decimal(v_open_first),
                    'closing', a_skd_typed_decimal(v_close_last),
                    'turnover', a_skd_typed_decimal(v_turn_agg)
                ));
            END LOOP;

            FOREACH v_flow IN ARRAY v_flows LOOP
                SELECT sum(a_skd_bal_json_to_numeric(vals->v_flow)), bool_and(vals ? v_flow)
                  INTO v_turn_agg,v_first_set FROM _skd_bal_raw
                 WHERE dim_key=v_dk AND period_key=v_pk;
                IF NOT v_first_set THEN RAISE EXCEPTION 'Missing formula field %',v_flow; END IF;
                v_b_flows := v_b_flows || jsonb_build_object(v_flow,a_skd_typed_decimal(v_turn_agg));
            END LOOP;
            INSERT INTO _skd_bal_bucket(dim_key, dims, period_key, period_vals, pair_states, flows)
            VALUES (v_dk, v_b_dims, v_pk, v_b_pvals, v_b_states, v_b_flows);
        END;
    END LOOP;

    SELECT coalesce(array_agg(DISTINCT dim_key ORDER BY dim_key), ARRAY[]::text[])
      INTO v_observed_keys
      FROM _skd_bal_bucket;

    -- Step 2: Build calendar periods strictly over observed keys (R24, R47, R48, SKM-10)
    v_calendar_periods := ARRAY[]::text[];
    IF v_calendar IS NOT NULL AND v_calendar <> 'null'::jsonb
       AND nullif(v_calendar->>'begin', '') IS NOT NULL
       AND nullif(v_calendar->>'end', '') IS NOT NULL THEN
        DECLARE
            v_cur_d date;
            v_gen_list text[] := ARRAY[]::text[];
            v_max_periods int := coalesce((v_calendar->>'maxCalendarPeriods')::int, 5000);
            v_max_rows int := coalesce((v_calendar->>'maxTimelineRows')::int, 50000);
            v_gen_cnt int := 0;
        BEGIN
            v_cal_grain := lower(coalesce(v_calendar->>'grain', 'day'));
            v_cal_begin := a_skd_align_period_date((substring(v_calendar->>'begin' FROM '^(\d{4}-\d{2}-\d{2})'))::date, v_cal_grain);
            v_cal_end := (substring(v_calendar->>'end' FROM '^(\d{4}-\d{2}-\d{2})'))::date;
            v_cur_d := v_cal_begin;
            WHILE v_cur_d <= v_cal_end LOOP
                v_gen_cnt := v_gen_cnt + 1;
                IF v_gen_cnt > v_max_periods THEN
                    v_diags := v_diags || jsonb_build_array(jsonb_build_object(
                        'code', 'calendar_limit_exceeded',
                        'severity', 'error',
                        'field', v_calendar->>'field',
                        'message', format('Calendar addition exceeds maximum period limit (%s). Narrow the report period or choose a coarser grain.', v_max_periods)
                    ));
                    RETURN jsonb_build_object(
                        'ok', false, 'diagnostics', v_diags, 'validation', v_validation,
                        'observedKeys', '[]'::jsonb, 'calendarPeriods', '[]'::jsonb,
                        'admittedFilters', '[]'::jsonb, 'timelineRows', '[]'::jsonb,
                        'groups', '[]'::jsonb, 'pivot', NULL, 'overall', '{}'::jsonb
                    );
                END IF;
                v_gen_list := array_append(v_gen_list, to_char(v_cur_d, 'YYYY-MM-DD'));
                v_cur_d := a_skd_step_period_date(v_cur_d, v_cal_grain);
            END LOOP;
            SELECT coalesce(array_agg(DISTINCT pk ORDER BY pk), ARRAY[]::text[])
              INTO v_calendar_periods
              FROM (
                  SELECT unnest(v_gen_list) AS pk
                  UNION
                  SELECT CASE
                      WHEN v_preserve_exact THEN b.period_key
                      WHEN b.period_key ~ '^\d{4}-\d{2}-\d{2}' THEN
                          to_char(a_skd_align_period_date(substring(b.period_key FROM '^(\d{4}-\d{2}-\d{2})')::date, v_cal_grain), 'YYYY-MM-DD')
                      ELSE b.period_key
                  END AS pk
                    FROM _skd_bal_bucket b
              ) u;
            IF cardinality(v_observed_keys)::bigint * cardinality(v_calendar_periods)::bigint > v_max_rows THEN
                v_diags := v_diags || jsonb_build_array(jsonb_build_object(
                    'code', 'calendar_limit_exceeded',
                    'severity', 'error',
                    'field', v_calendar->>'field',
                    'message', format('Calendar addition would produce %s timeline rows, exceeding limit (%s).',
                                      cardinality(v_observed_keys)::bigint * cardinality(v_calendar_periods)::bigint, v_max_rows)
                ));
                RETURN jsonb_build_object(
                    'ok', false, 'diagnostics', v_diags, 'validation', v_validation,
                    'observedKeys', '[]'::jsonb, 'calendarPeriods', '[]'::jsonb,
                    'admittedFilters', '[]'::jsonb, 'timelineRows', '[]'::jsonb,
                    'groups', '[]'::jsonb, 'pivot', NULL, 'overall', '{}'::jsonb
                );
            END IF;
        END;
    ELSIF v_selection IS NOT NULL THEN
        -- Project only finite selections. The source remains intact for the
        -- previous/next state lookup, including movements on excluded days.
        v_days := a_skd_candidate_days(jsonb_build_object('kind','group',
            'items',(p_spec->'lockedPeriods') || (v_selection->'groupConditions')),v_selection->>'axis')
            * datemultirange(daterange((v_selection->>'begin')::date,(v_selection->>'end')::date,'[]'));
        IF EXISTS (SELECT FROM unnest(v_days) r WHERE lower_inf(r) OR upper_inf(r)) THEN
            SELECT array_agg(DISTINCT period_key ORDER BY period_key)
              INTO v_calendar_periods FROM _skd_bal_bucket;
        ELSE
            IF (SELECT sum(upper(r)-lower(r)) FROM unnest(v_days) r) > (v_selection->>'limit')::int THEN
                RAISE SQLSTATE 'P2001' USING MESSAGE='Too many selected days for this report';
            END IF;
            SELECT coalesce(array_agg(pk ORDER BY pk), ARRAY[]::text[]) INTO v_calendar_periods
              FROM (
                SELECT to_char(lower(r)+n,'YYYY-MM-DD') AS pk FROM unnest(v_days) r
                  CROSS JOIN LATERAL generate_series(0,upper(r)-lower(r)-1) n
                UNION
                -- Group filters run after record filters, on the other axes too.
                SELECT period_key FROM _skd_bal_bucket WHERE v_selection->'groupConditions'<>'[]'
              ) candidates;
            IF v_selection->>'end' IS NULL THEN
                v_key_end := coalesce(v_key_end,upper(v_days));
                -- A future first movement alone cannot introduce a dimension
                -- into an earlier selection with an open register end.
                SELECT coalesce(array_agg(DISTINCT dim_key),ARRAY[]::text[]) INTO v_observed_keys
                  FROM _skd_bal_bucket WHERE v_key_end='infinity'::date OR period_key < to_char(v_key_end,'YYYY-MM-DD');
            END IF;
        END IF;
        IF cardinality(v_observed_keys)::bigint * cardinality(v_calendar_periods) > (v_selection->>'limit')::int THEN
            RAISE SQLSTATE 'P2001' USING MESSAGE='Too many selected balance rows for this report';
        END IF;
    ELSE
        SELECT coalesce(array_agg(DISTINCT period_key ORDER BY period_key), ARRAY[]::text[])
          INTO v_calendar_periods
          FROM _skd_bal_bucket;
    END IF;

    -- Step 3: Sparse gap fill per dimension key using LATERAL neighbor lookups (NO IGNORE NULLS!)
    -- Nearest NEXT observed row -> Opening; after last row -> last row's Closing.
    CREATE TEMP TABLE IF NOT EXISTS _skd_bal_timeline (
        dim_key text,
        dims jsonb,
        period_key text,
        period_vals jsonb,
        is_padded boolean,
        vals jsonb
    ) ON COMMIT DROP;
    TRUNCATE _skd_bal_timeline;

    FOR v_rec IN
        WITH keys AS (
            SELECT DISTINCT ON (dim_key) dim_key, dims
              FROM _skd_bal_bucket
             WHERE v_selection IS NULL OR dim_key = ANY(v_observed_keys)
             ORDER BY dim_key
        ),
        grid AS (
            SELECT k.dim_key, k.dims, p.pk AS period_key
              FROM keys k
              CROSS JOIN unnest(v_calendar_periods) AS p(pk)
        )
        SELECT
            g.dim_key,
            g.dims,
            g.period_key,
            cur.period_vals AS cur_pvals,
            cur.pair_states AS cur_states, cur.flows AS flows,
            nxt.pair_states AS nxt_states,
            lst.pair_states AS lst_states
        FROM grid g
        LEFT JOIN _skd_bal_bucket cur
               ON cur.dim_key = g.dim_key AND cur.period_key = g.period_key
        LEFT JOIN LATERAL (
            SELECT b.pair_states
              FROM _skd_bal_bucket b
             WHERE b.dim_key = g.dim_key AND b.period_key > g.period_key
             ORDER BY b.period_key ASC
             LIMIT 1
        ) nxt ON cur.dim_key IS NULL
        LEFT JOIN LATERAL (
            SELECT b.pair_states
              FROM _skd_bal_bucket b
             WHERE b.dim_key = g.dim_key
             ORDER BY b.period_key DESC
             LIMIT 1
        ) lst ON cur.dim_key IS NULL AND nxt.pair_states IS NULL
        ORDER BY g.dim_key ASC, g.period_key ASC
    LOOP
        IF v_rec.cur_states IS NOT NULL THEN
            v_is_padded := false;
            v_pvals := v_rec.cur_pvals;
        ELSE
            v_is_padded := true;
            SELECT period_vals INTO v_pvals
              FROM _skd_bal_bucket
             WHERE period_key = v_rec.period_key
             LIMIT 1;
            IF v_pvals IS NULL AND cardinality(v_period_fields) = 1 THEN
                v_pvals := jsonb_build_object(v_period_fields[1], jsonb_build_object('kind', 'date', 'raw', v_rec.period_key));
            ELSE
                v_pvals := coalesce(v_pvals, '{}'::jsonb);
            END IF;
        END IF;

        v_row_vals := v_rec.dims || v_pvals || coalesce(v_rec.flows,v_blank_flows);
        -- Preserve accountTypeExpression values on timeline rows for ОСВ accounting balance evaluation (SKB-13)
        IF cardinality(v_acc_type_fields) > 0 THEN
            DECLARE
                v_atf text;
                v_atf_val jsonb;
            BEGIN
                FOREACH v_atf IN ARRAY v_acc_type_fields LOOP
                    SELECT vals->v_atf INTO v_atf_val
                      FROM _skd_bal_raw
                     WHERE dim_key = v_rec.dim_key AND vals ? v_atf
                     LIMIT 1;
                    IF v_atf_val IS NOT NULL THEN
                        v_row_vals := jsonb_set(v_row_vals, ARRAY[v_atf], v_atf_val);
                    END IF;
                END LOOP;
            END;
        END IF;
        FOR v_pair IN SELECT jsonb_array_elements(v_pairs) LOOP
            DECLARE
                v_grp text := v_pair->>'groupName';
                v_carry jsonb;
            BEGIN
                IF NOT v_is_padded THEN
                    v_row_vals := jsonb_set(v_row_vals, ARRAY[v_pair->>'openingField'], v_rec.cur_states->v_grp->'opening');
                    v_row_vals := jsonb_set(v_row_vals, ARRAY[v_pair->>'closingField'], v_rec.cur_states->v_grp->'closing');
                    IF v_pair->>'turnoverField' IS NOT NULL THEN
                        v_row_vals := jsonb_set(v_row_vals, ARRAY[v_pair->>'turnoverField'], v_rec.cur_states->v_grp->'turnover');
                    END IF;
                ELSE
                    v_carry := CASE
                        WHEN v_rec.nxt_states IS NOT NULL THEN v_rec.nxt_states->v_grp->'opening'
                        ELSE v_rec.lst_states->v_grp->'closing'
                    END;
                    v_carry := coalesce(v_carry, a_skd_bal_typed_null());
                    v_row_vals := jsonb_set(v_row_vals, ARRAY[v_pair->>'openingField'], v_carry);
                    v_row_vals := jsonb_set(v_row_vals, ARRAY[v_pair->>'closingField'], v_carry);
                    IF v_pair->>'turnoverField' IS NOT NULL THEN
                        -- Explicit calendar gaps are blank. A register boundary
                        -- without a calendar has numeric zero, but no movement.
                        v_row_vals := jsonb_set(v_row_vals, ARRAY[v_pair->>'turnoverField'],
                            CASE WHEN v_selection IS NOT NULL AND v_calendar IS NULL
                                 THEN a_skd_typed_decimal(0) ELSE a_skd_bal_typed_null() END);
                    END IF;
                END IF;
            END;
        END LOOP;

        INSERT INTO _skd_bal_timeline(dim_key, dims, period_key, period_vals, is_padded, vals)
        VALUES (v_rec.dim_key, v_rec.dims, v_rec.period_key, v_pvals, v_is_padded, v_row_vals);
    END LOOP;

    SELECT coalesce(jsonb_agg(jsonb_build_object(
        'dimKey', dim_key,
        'dims', dims,
        'periodKey', period_key,
        'periodValues', period_vals,
        'isPadded', is_padded,
        'values', vals
    ) ORDER BY dim_key ASC, period_key ASC), '[]'::jsonb)
      INTO v_timeline
      FROM _skd_bal_timeline;

    -- Calendar states depend on periods outside a disjoint selection. Apply
    -- inherited period constraints only after rebuilding states under RLS.
    IF jsonb_array_length(p_spec->'lockedPeriods') > 0 THEN
        SELECT coalesce(jsonb_agg(t ORDER BY n),'[]') INTO v_timeline
          FROM jsonb_array_elements(v_timeline) WITH ORDINALITY a(t,n)
         WHERE a_skd_row_matches_filters(t->'values',p_spec->'lockedPeriods');
    END IF;

    -- Decide the two axes independently on the full timeline. Only then
    -- intersect the admitted keys, and recalculate the cells and both margins.
    IF jsonb_typeof(v_pivot_spec) = 'object' THEN
        SELECT array_agg(f) INTO v_top_fields FROM jsonb_array_elements_text(
            (v_pivot_spec->'rowFields') || (v_pivot_spec->'colFields')) f;
    ELSE
        v_top_fields := ARRAY[v_group_levels->0->'fields'->>0];
    END IF;
    FOREACH v_axis IN ARRAY coalesce(v_top_fields, ARRAY[]::text[]) LOOP
        SELECT jsonb_agg(c) INTO v_conditions FROM jsonb_array_elements(p_spec->'groupFilters') c
         WHERE c->>'groupField'=v_axis AND coalesce((c->>'use')::boolean,true);
        IF v_conditions IS NULL THEN CONTINUE; END IF;
        v_axis_level := jsonb_build_object('fields',jsonb_build_array(v_axis),'conditions',v_conditions);
        IF jsonb_typeof(v_pivot_spec) IS DISTINCT FROM 'object'
           AND v_group_levels->0->>'groupType' IN ('hierarchy','hierarchy_only')
           AND jsonb_typeof(v_group_levels->0->'hierarchyParents')='object' THEN
            v_axis_level := (v_group_levels->0) || v_axis_level;
            v_group_levels := jsonb_set(v_group_levels,'{0}',v_axis_level);
        END IF;
        v_candidate := a_skd_build_balance_groups(v_timeline, jsonb_build_array(v_axis_level),
            0, ARRAY[]::text[], v_pairs,v_dim_keys,v_formulas,v_resource_paths,NULL, v_acc_groups);
        -- A qualifying root admits its whole subtree to the grand total.
        -- Nested predicates only control the visibility of individual groups.
        WITH RECURSIVE admitted(val) AS (
            SELECT g->'keys'->v_axis->'raw' FROM jsonb_array_elements(v_candidate) g
            UNION
            SELECT to_jsonb(child.key) FROM admitted parent
              JOIN jsonb_each(v_axis_level->'hierarchyParents') child
                ON child.value->'parent'=parent.val AND parent.val NOT IN ('null'::jsonb,'""'::jsonb)
        )
        SELECT v_admitted || jsonb_build_array(jsonb_build_object('field',v_axis,'op','in',
            'value',coalesce(jsonb_agg(val),'[]'))) INTO v_admitted FROM admitted;
    END LOOP;
    IF v_admitted <> '[]' THEN
        SELECT coalesce(jsonb_agg(t ORDER BY i),'[]') INTO v_timeline
        FROM jsonb_array_elements(v_timeline) WITH ORDINALITY entries(t,i)
        WHERE a_skd_row_matches_filters(t->'values',v_admitted);
    END IF;

    -- Step 4: Groups (with downward formula inheritance & optional displayOrder on output)
    v_groups := a_skd_build_balance_groups(
        v_timeline, v_group_levels, 0, ARRAY[]::text[],
        v_pairs, v_dim_keys, v_formulas, v_resource_paths, v_display_order, v_acc_groups
    );

    -- Step 5: Grand Total (Overall) — always recomputed from per-key summaries across full slice
    v_overall_summaries := a_skd_summarize_balance_slice(v_timeline, v_pairs, v_dim_keys, v_acc_groups);
    v_overall := a_skd_eval_slice_formulas(v_formulas, v_resource_paths, v_overall_summaries, ARRAY[]::text[], true, v_acc_groups);

    -- Step 6: Optional Pivot (B41, B42) — always recomputed from exact intersection slice
    IF v_pivot_spec IS NOT NULL AND v_pivot_spec <> 'null'::jsonb THEN
        SELECT coalesce(array_agg(x), ARRAY[]::text[]) INTO v_row_fields
          FROM jsonb_array_elements_text(v_pivot_spec->'rowFields') x;
        SELECT coalesce(array_agg(x), ARRAY[]::text[]) INTO v_col_fields
          FROM jsonb_array_elements_text(v_pivot_spec->'colFields') x;

        -- SKM-14: Structural JSONB pivot axis keys (never collide on '|' or '=' in dimension values)
        FOR v_rec IN
            WITH keyed AS (
                SELECT
                    e,
                    a_skd_bal_struct_key(e->'values', v_row_fields) AS rjson,
                    (SELECT jsonb_object_agg(f, coalesce(e->'values'->f, a_skd_bal_typed_null()))
                       FROM unnest(v_row_fields) f) AS robj
                  FROM jsonb_array_elements(v_timeline) e
            )
            SELECT rjson::text AS rk, rjson, (array_agg(robj))[1] AS keys_obj, jsonb_agg(e ORDER BY e->>'periodKey' ASC) AS entries
              FROM keyed GROUP BY rjson ORDER BY rjson::text
        LOOP
            v_slice_sum := a_skd_summarize_balance_slice(v_rec.entries, v_pairs, v_dim_keys, v_acc_groups);
            v_row_headers := v_row_headers || jsonb_build_array(jsonb_build_object(
                'key', v_rec.rk,
                'keyJson', v_rec.rjson,
                'keys', v_rec.keys_obj,
                'totals', a_skd_eval_slice_formulas(v_formulas, v_resource_paths, v_slice_sum, v_row_fields, false, v_acc_groups)
            ));
        END LOOP;

        FOR v_rec IN
            WITH keyed AS (
                SELECT
                    e,
                    a_skd_bal_struct_key(e->'values', v_col_fields) AS cjson,
                    (SELECT jsonb_object_agg(f, coalesce(e->'values'->f, a_skd_bal_typed_null()))
                       FROM unnest(v_col_fields) f) AS cobj
                  FROM jsonb_array_elements(v_timeline) e
            )
            SELECT cjson::text AS ck, cjson, (array_agg(cobj))[1] AS keys_obj, jsonb_agg(e ORDER BY e->>'periodKey' ASC) AS entries
              FROM keyed GROUP BY cjson ORDER BY cjson::text
        LOOP
            v_slice_sum := a_skd_summarize_balance_slice(v_rec.entries, v_pairs, v_dim_keys, v_acc_groups);
            v_col_headers := v_col_headers || jsonb_build_array(jsonb_build_object(
                'key', v_rec.ck,
                'keyJson', v_rec.cjson,
                'keys', v_rec.keys_obj,
                'totals', a_skd_eval_slice_formulas(v_formulas, v_resource_paths, v_slice_sum, v_col_fields, false, v_acc_groups)
            ));
        END LOOP;

        v_row_headers := a_skd_sort_balance_items(v_row_headers,v_display_order);
        v_col_headers := a_skd_sort_balance_items(v_col_headers,v_display_order);
        FOR v_rh IN SELECT jsonb_array_elements(v_row_headers) LOOP
            FOR v_ch IN SELECT jsonb_array_elements(v_col_headers) LOOP
                SELECT coalesce(jsonb_agg(e ORDER BY e->>'periodKey' ASC), '[]'::jsonb)
                  INTO v_slice
                  FROM jsonb_array_elements(v_timeline) e
                 WHERE a_skd_bal_struct_key(e->'values', v_row_fields) = (v_rh->'keyJson')
                   AND a_skd_bal_struct_key(e->'values', v_col_fields) = (v_ch->'keyJson');

                v_slice_sum := a_skd_summarize_balance_slice(v_slice, v_pairs, v_dim_keys, v_acc_groups);
                v_cells := v_cells || jsonb_build_array(jsonb_build_object(
                    'rowKey', v_rh->>'key',
                    'colKey', v_ch->>'key',
                    'rowKeys', v_rh->'keys',
                    'colKeys', v_ch->'keys',
                    'values', a_skd_eval_slice_formulas(v_formulas, v_resource_paths, v_slice_sum, v_row_fields || v_col_fields, false, v_acc_groups)
                ));
            END LOOP;
        END LOOP;

        v_pivot := jsonb_build_object(
            'rowFields', to_jsonb(v_row_fields),
            'colFields', to_jsonb(v_col_fields),
            'rowHeaders', v_row_headers,
            'colHeaders', v_col_headers,
            'cells', v_cells,
            'grandTotals', v_overall
        );
    END IF;

    -- Apply displayOrder to timelineRows output (AFTER all temporal calculations!)
    v_timeline := a_skd_sort_balance_items(v_timeline,v_display_order);

    RETURN jsonb_build_object(
        'ok', true,
        'diagnostics', v_diags,
        'validation', v_validation,
        'observedKeys', to_jsonb(v_observed_keys),
        'keyEnd', coalesce(v_key_end,'infinity'::date),
        'calendarPeriods', to_jsonb(v_calendar_periods),
        'timelineRows', v_timeline,
        'groups', v_groups,
        'pivot', v_pivot,
        'overall', v_overall,
        'admittedFilters',v_admitted,
        'overallPerKeySummaries', v_overall_summaries
    );
END;
$$;
REVOKE ALL ON FUNCTION a_skd_compute_balance_stream(jsonb) FROM PUBLIC, r1_runtime;
