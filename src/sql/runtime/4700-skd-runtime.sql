-- TypeSer SKD (Data Composition System) Runtime SQL (SKDI-06b, SKDN-01–06).
-- Idempotent installation inside the selected configuration schema.
-- Requires: a_ctx, a_result, a_log_error, a_runtime_publication, a_site_ref,
--           a_auth_user_uuid, and role r1_runtime.

-- ---------------------------------------------------------------------------
-- 1. Metadata & Transient Result Tables
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS a_skd_report_map (
    site                a_site_ref NOT NULL,
    report_code         text NOT NULL CHECK (length(report_code) BETWEEN 1 AND 128),
    type_code           integer,
    report_name         text NOT NULL,
    schema_version      bigint NOT NULL DEFAULT 1 CHECK (schema_version > 0),
    query_sql           text NOT NULL,
    public_fields       jsonb NOT NULL DEFAULT '[]'::jsonb,
    parameters          jsonb NOT NULL DEFAULT '[]'::jsonb,
    fixed_settings      jsonb NOT NULL DEFAULT '{}'::jsonb,
    drilldown_targets   jsonb NOT NULL DEFAULT '[]'::jsonb,
    templates           jsonb NOT NULL DEFAULT '[]'::jsonb,
    template_defs       jsonb NOT NULL DEFAULT '[]'::jsonb,
    row_limit           integer NOT NULL DEFAULT 10000 CHECK (row_limit > 0 AND row_limit <= 1000000),
    ttl_seconds         integer NOT NULL DEFAULT 3600 CHECK (ttl_seconds BETWEEN 60 AND 86400),
    enabled             boolean NOT NULL DEFAULT true,
    variants            jsonb NOT NULL DEFAULT '[]'::jsonb,
    default_settings    jsonb NOT NULL DEFAULT '{}'::jsonb,
    hidden_fields       jsonb NOT NULL DEFAULT '[]'::jsonb,
    schema_hash         text NOT NULL DEFAULT '',
    updated_at          timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (site, report_code)
);
ALTER TABLE a_skd_report_map ADD COLUMN IF NOT EXISTS type_code integer;
ALTER TABLE a_skd_report_map ADD COLUMN IF NOT EXISTS variants jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE a_skd_report_map ADD COLUMN IF NOT EXISTS default_settings jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE a_skd_report_map ADD COLUMN IF NOT EXISTS hidden_fields jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE a_skd_report_map ADD COLUMN IF NOT EXISTS schema_hash text NOT NULL DEFAULT '';
ALTER TABLE a_skd_report_map ADD COLUMN IF NOT EXISTS templates jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE a_skd_report_map ADD COLUMN IF NOT EXISTS template_defs jsonb NOT NULL DEFAULT '[]'::jsonb;
REVOKE ALL ON a_skd_report_map FROM PUBLIC, r1_runtime;

CREATE TABLE IF NOT EXISTS a_skd_result_instance (
    result_id           text PRIMARY KEY CHECK (result_id ~ '^skdr_[0-9a-f]{32,64}$'),
    site                a_site_ref NOT NULL,
    user_ref            a_auth_user_uuid NOT NULL,
    window_id           text NOT NULL CHECK (length(window_id) BETWEEN 1 AND 128),
    report_code         text NOT NULL,
    variant_name        text NOT NULL DEFAULT 'Default',
    schema_version      bigint NOT NULL,
    effective_params    jsonb NOT NULL DEFAULT '{}'::jsonb,
    effective_filters   jsonb NOT NULL DEFAULT '[]'::jsonb,
    effective_settings  jsonb NOT NULL DEFAULT '{}'::jsonb,
    drill_context       jsonb NOT NULL DEFAULT '{}'::jsonb,
    parent_result_id    text,
    row_count           integer NOT NULL DEFAULT 0,
    overflow            boolean NOT NULL DEFAULT false,
    created_at          timestamptz NOT NULL DEFAULT clock_timestamp(),
    expires_at          timestamptz NOT NULL
);
ALTER TABLE a_skd_result_instance ADD COLUMN IF NOT EXISTS effective_settings jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE a_skd_result_instance ADD COLUMN IF NOT EXISTS drill_context jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE a_skd_result_instance ADD COLUMN IF NOT EXISTS parent_result_id text;
CREATE INDEX IF NOT EXISTS a_skd_result_instance_user_win_idx
    ON a_skd_result_instance (user_ref, site, window_id);
CREATE INDEX IF NOT EXISTS a_skd_result_instance_exp_idx
    ON a_skd_result_instance (expires_at);
REVOKE ALL ON a_skd_result_instance FROM PUBLIC, r1_runtime;

CREATE TABLE IF NOT EXISTS a_skd_result_action (
    action_token        text PRIMARY KEY CHECK (action_token ~ '^skd_[0-9a-f]{64}$'),
    result_id           text NOT NULL REFERENCES a_skd_result_instance (result_id) ON DELETE CASCADE,
    site                a_site_ref NOT NULL,
    user_ref            a_auth_user_uuid NOT NULL,
    source_report_code  text NOT NULL,
    schema_version      bigint NOT NULL,
    action_kind         text NOT NULL CHECK (action_kind IN ('drill_down', 'open_value', 'open_report')),
    context_keys        jsonb NOT NULL DEFAULT '{}'::jsonb,
    row_axis_keys       jsonb,
    col_axis_keys       jsonb,
    resource_field      text,
    record_key          jsonb,
    target_variant      text,
    drill_fields        jsonb NOT NULL DEFAULT '[]'::jsonb,
    reference_guid      text,
    allowed_targets     jsonb NOT NULL DEFAULT '[]'::jsonb,
    created_at          timestamptz NOT NULL DEFAULT clock_timestamp(),
    expires_at          timestamptz NOT NULL
);
ALTER TABLE a_skd_result_action ADD COLUMN IF NOT EXISTS row_axis_keys jsonb;
ALTER TABLE a_skd_result_action ADD COLUMN IF NOT EXISTS col_axis_keys jsonb;
ALTER TABLE a_skd_result_action ADD COLUMN IF NOT EXISTS resource_field text;
ALTER TABLE a_skd_result_action ADD COLUMN IF NOT EXISTS record_key jsonb;
ALTER TABLE a_skd_result_action ADD COLUMN IF NOT EXISTS target_variant text;
ALTER TABLE a_skd_result_action ADD COLUMN IF NOT EXISTS drill_fields jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE a_skd_result_action ADD COLUMN IF NOT EXISTS reference_guid text;
CREATE INDEX IF NOT EXISTS a_skd_result_action_result_idx
    ON a_skd_result_action (result_id);
REVOKE ALL ON a_skd_result_action FROM PUBLIC, r1_runtime;

-- JSON null is a reset marker. Keep the generation without applying or listing the old settings.
CREATE TABLE IF NOT EXISTS a_skd_user_settings (
    user_ref            a_auth_user_uuid NOT NULL,
    site                a_site_ref NOT NULL,
    report_code         text NOT NULL,
    variant_name        text NOT NULL DEFAULT 'Default',
    settings_key        text NOT NULL DEFAULT 'default',
    generation          bigint NOT NULL DEFAULT 1,
    label               text NOT NULL DEFAULT '',
    schema_version      bigint NOT NULL DEFAULT 1,
    settings            jsonb NOT NULL DEFAULT '{}'::jsonb,
    updated_at          timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (user_ref, site, report_code, variant_name, settings_key)
);
ALTER TABLE a_skd_user_settings ADD COLUMN IF NOT EXISTS settings_key text NOT NULL DEFAULT 'default';
ALTER TABLE a_skd_user_settings ADD COLUMN IF NOT EXISTS generation bigint NOT NULL DEFAULT 1;
ALTER TABLE a_skd_user_settings ADD COLUMN IF NOT EXISTS label text NOT NULL DEFAULT '';
DO $$
DECLARE
    v_pk_cols text;
BEGIN
    SELECT string_agg(a.attname, ',' ORDER BY k.ord)
      INTO v_pk_cols
      FROM pg_constraint c
      JOIN pg_class t ON t.oid = c.conrelid
      JOIN pg_namespace n ON n.oid = t.relnamespace
      CROSS JOIN LATERAL unnest(c.conkey) WITH ORDINALITY AS k(attnum, ord)
      JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = k.attnum
     WHERE n.nspname = current_schema()
       AND t.relname = 'a_skd_user_settings'
       AND c.contype = 'p';
    IF v_pk_cols IS NOT NULL AND v_pk_cols <> 'user_ref,site,report_code,variant_name,settings_key' THEN
        ALTER TABLE a_skd_user_settings DROP CONSTRAINT a_skd_user_settings_pkey;
        ALTER TABLE a_skd_user_settings ADD PRIMARY KEY (user_ref, site, report_code, variant_name, settings_key);
    END IF;
END;
$$;
REVOKE ALL ON a_skd_user_settings FROM PUBLIC, r1_runtime;

CREATE TABLE IF NOT EXISTS a_skd_report_variants (
    site                a_site_ref NOT NULL,
    report_code         text NOT NULL CHECK (length(report_code) BETWEEN 1 AND 128),
    variant_key         text NOT NULL CHECK (length(variant_key) BETWEEN 1 AND 128),
    presentation        text NOT NULL CHECK (length(presentation) BETWEEN 1 AND 256),
    owner_user_ref      a_auth_user_uuid NOT NULL,
    is_shared           boolean NOT NULL DEFAULT false,
    base_variant        text NOT NULL DEFAULT 'Default',
    settings            jsonb NOT NULL DEFAULT '{}'::jsonb,
    created_at          timestamptz NOT NULL DEFAULT clock_timestamp(),
    updated_at          timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (site, report_code, owner_user_ref, variant_key)
);
CREATE INDEX IF NOT EXISTS a_skd_report_variants_site_report_idx
    ON a_skd_report_variants (site, report_code);
CREATE UNIQUE INDEX IF NOT EXISTS a_skd_report_variants_shared_uniq
    ON a_skd_report_variants (site, report_code, variant_key)
    WHERE is_shared;
REVOKE ALL ON a_skd_report_variants FROM PUBLIC, r1_runtime;

-- ---------------------------------------------------------------------------
-- 2. Unified Fail-Closed Access Check via a_capabilities (SKB-07)
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION a_skd_can_read_report(ctx a_ctx, in_report_code text)
RETURNS boolean
LANGUAGE plpgsql STABLE AS
$$
DECLARE
    v_type_code integer;
    v_caps jsonb;
BEGIN
    IF ctx.site IS NULL OR ctx.current_user_ref IS NULL OR coalesce(in_report_code, '') = '' THEN
        RETURN false;
    END IF;
    SELECT m.type_code
      INTO v_type_code
      FROM a_skd_report_map m
     WHERE m.site = ctx.site AND m.report_code = in_report_code AND m.enabled;
    IF NOT FOUND OR v_type_code IS NULL THEN
        RETURN false;
    END IF;
    v_caps := a_capabilities(ctx);
    RETURN (coalesce((v_caps->'types'->>v_type_code::text)::int, 0) & 1) = 1;
END;
$$;
REVOKE ALL ON FUNCTION a_skd_can_read_report(a_ctx, text) FROM PUBLIC, r1_runtime;

-- ---------------------------------------------------------------------------
-- 3. RLS-Enforced Dynamic SKD Query Runner (OWNER TO r1_runtime)
-- ---------------------------------------------------------------------------

DROP FUNCTION IF EXISTS a_execute_rls_skd_query(text, text, jsonb, integer) CASCADE;
DROP FUNCTION IF EXISTS a_execute_rls_skd_query(text, text, jsonb, integer, integer) CASCADE;
CREATE FUNCTION a_execute_rls_skd_query(
    in_sql text,
    in_schema text,
    in_params jsonb,
    in_limit integer,
    in_param_arity integer DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp AS
$$
DECLARE
    v_sql text;
    v_wrapped text;
    v_rows jsonb := '[]'::jsonb;
    v_count integer := 0;
    v_arity integer := in_param_arity;
    v_len integer;
    v_pos integer := 1;
    v_ch text;
    v_next text;
    v_quote text;
    v_depth integer;
    v_delim text;
    v_end integer;
    v_close_off integer;
    v_has_param2 boolean := false;
BEGIN
    IF in_schema IS NULL OR in_schema !~ '^[a-z][a-z0-9_]*$' THEN
        RAISE EXCEPTION 'Invalid SKD query schema: %', coalesce(in_schema, '<NULL>');
    END IF;
    IF in_limit IS NULL OR in_limit <= 0 OR in_limit > 1000000 THEN
        RAISE EXCEPTION 'Invalid SKD row limit: %', coalesce(in_limit::text, '<NULL>');
    END IF;
    IF in_sql IS NULL OR pg_catalog.btrim(in_sql) = '' THEN
        RAISE EXCEPTION 'SKD query SQL cannot be empty';
    END IF;
    IF v_arity IS NOT NULL AND v_arity NOT IN (1, 2) THEN
        RAISE EXCEPTION 'Invalid SKD parameter arity: %', v_arity;
    END IF;

    v_sql := pg_catalog.regexp_replace(pg_catalog.btrim(in_sql), ';+\s*$', '');

    -- Determine parameter arity when caller omitted explicit arity: lex strings & comments
    -- so literal '$200' or comments containing '$2' never misclassify 1-param SQL as 2-param.
    IF v_arity IS NULL THEN
        v_len := pg_catalog.length(v_sql);
        WHILE v_pos <= v_len LOOP
            v_ch := pg_catalog.substr(v_sql, v_pos, 1);
            IF pg_catalog.substr(v_sql, v_pos, 2) = '--' THEN
                v_pos := v_pos + 2;
                WHILE v_pos <= v_len AND pg_catalog.substr(v_sql, v_pos, 1) NOT IN (pg_catalog.chr(10), pg_catalog.chr(13)) LOOP
                    v_pos := v_pos + 1;
                END LOOP;
            ELSIF pg_catalog.substr(v_sql, v_pos, 2) = '/*' THEN
                v_depth := 1;
                v_pos := v_pos + 2;
                WHILE v_pos <= v_len AND v_depth > 0 LOOP
                    IF pg_catalog.substr(v_sql, v_pos, 2) = '/*' THEN
                        v_depth := v_depth + 1;
                        v_pos := v_pos + 2;
                    ELSIF pg_catalog.substr(v_sql, v_pos, 2) = '*/' THEN
                        v_depth := v_depth - 1;
                        v_pos := v_pos + 2;
                    ELSE
                        v_pos := v_pos + 1;
                    END IF;
                END LOOP;
            ELSIF v_ch IN ('E', 'e') AND pg_catalog.substr(v_sql, v_pos + 1, 1) = ''''
                  AND (v_pos = 1 OR pg_catalog.substr(v_sql, v_pos - 1, 1) !~ '[A-Za-z0-9_$]') THEN
                v_pos := v_pos + 2;
                WHILE v_pos <= v_len LOOP
                    v_ch := pg_catalog.substr(v_sql, v_pos, 1);
                    IF v_ch = pg_catalog.chr(92) THEN
                        v_pos := v_pos + 2;
                    ELSIF v_ch = '''' THEN
                        v_pos := v_pos + 1;
                        IF pg_catalog.substr(v_sql, v_pos, 1) = '''' THEN
                            v_pos := v_pos + 1;
                        ELSE
                            EXIT;
                        END IF;
                    ELSE
                        v_pos := v_pos + 1;
                    END IF;
                END LOOP;
            ELSIF v_ch IN ('''', '"') THEN
                v_quote := v_ch;
                v_pos := v_pos + 1;
                WHILE v_pos <= v_len LOOP
                    v_ch := pg_catalog.substr(v_sql, v_pos, 1);
                    IF v_ch = v_quote THEN
                        v_pos := v_pos + 1;
                        IF pg_catalog.substr(v_sql, v_pos, 1) = v_quote THEN
                            v_pos := v_pos + 1;
                        ELSE
                            EXIT;
                        END IF;
                    ELSE
                        v_pos := v_pos + 1;
                    END IF;
                END LOOP;
            ELSIF v_ch = '$' THEN
                v_next := pg_catalog.substr(v_sql, v_pos + 1, 1);
                IF v_next = '2' AND pg_catalog.substr(v_sql, v_pos + 2, 1) !~ '^[0-9]$' THEN
                    v_has_param2 := true;
                    EXIT;
                ELSIF v_next = '$' OR v_next ~ '^[A-Za-z_]$' OR pg_catalog.ascii(v_next) >= 128 THEN
                    v_end := v_pos + 1;
                    IF v_next <> '$' THEN
                        v_end := v_end + 1;
                        WHILE v_end <= v_len LOOP
                            v_ch := pg_catalog.substr(v_sql, v_end, 1);
                            EXIT WHEN NOT (v_ch ~ '^[A-Za-z0-9_]$' OR pg_catalog.ascii(v_ch) >= 128);
                            v_end := v_end + 1;
                        END LOOP;
                    END IF;
                    IF pg_catalog.substr(v_sql, v_end, 1) = '$' THEN
                        v_delim := pg_catalog.substr(v_sql, v_pos, v_end - v_pos + 1);
                        v_close_off := pg_catalog.strpos(pg_catalog.substr(v_sql, v_end + 1), v_delim);
                        IF v_close_off > 0 THEN
                            v_pos := v_end + v_close_off + pg_catalog.length(v_delim);
                        ELSE
                            v_pos := v_len + 1;
                        END IF;
                    ELSE
                        v_pos := v_pos + 1;
                    END IF;
                ELSE
                    v_pos := v_pos + 1;
                END IF;
            ELSE
                v_pos := v_pos + 1;
            END IF;
        END LOOP;
        v_arity := CASE WHEN v_has_param2 THEN 2 ELSE 1 END;
    END IF;

    PERFORM pg_catalog.set_config(
        'search_path',
        pg_catalog.format('%I, pg_temp', in_schema),
        true
    );

    -- Fetch at most in_limit + 1 rows in one O(N) aggregate to detect overflow without O(N^2) concat.
    v_wrapped := pg_catalog.format(
        'SELECT pg_catalog.count(*)::integer AS row_count, '
        'coalesce(pg_catalog.jsonb_agg(row_json ORDER BY _skd_ord), ''[]''::jsonb) AS rows '
        'FROM (SELECT pg_catalog.to_jsonb(_skd_r) AS row_json, pg_catalog.row_number() OVER () AS _skd_ord '
        'FROM (%s' || pg_catalog.chr(10) || ') AS _skd_r LIMIT %s) AS _skd_s',
        v_sql,
        in_limit + 1
    );

    IF v_arity = 2 THEN
        EXECUTE v_wrapped INTO v_count, v_rows USING NULL::uuid, coalesce(in_params, '{}'::jsonb);
    ELSE
        EXECUTE v_wrapped INTO v_count, v_rows USING coalesce(in_params, '{}'::jsonb);
    END IF;

    IF v_count > in_limit THEN
        RETURN pg_catalog.jsonb_build_object(
            'overflow', true,
            'limit', in_limit
        );
    END IF;

    RETURN pg_catalog.jsonb_build_object(
        'overflow', false,
        'rows', coalesce(v_rows, '[]'::jsonb)
    );
END;
$$;

DO $skd_grant$ BEGIN EXECUTE format('GRANT CREATE ON SCHEMA %I TO r1_runtime', current_schema()); END; $skd_grant$;
ALTER FUNCTION a_execute_rls_skd_query(text, text, jsonb, integer, integer) OWNER TO r1_runtime;
DO $skd_grant$ BEGIN EXECUTE format('REVOKE CREATE ON SCHEMA %I FROM r1_runtime', current_schema()); END; $skd_grant$;
REVOKE ALL ON FUNCTION a_execute_rls_skd_query(text, text, jsonb, integer, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION a_execute_rls_skd_query(text, text, jsonb, integer, integer) TO CURRENT_USER;

-- ---------------------------------------------------------------------------
-- 4. Exact-Numeric AST Expression Evaluator (mirrors src/platform/skd/expression.ts)
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION a_skd_typed_null()
RETURNS jsonb
LANGUAGE sql IMMUTABLE AS
$$ SELECT '{"kind":"null","raw":null}'::jsonb; $$;
REVOKE ALL ON FUNCTION a_skd_typed_null() FROM PUBLIC, r1_runtime;

CREATE OR REPLACE FUNCTION a_skd_json_to_numeric(in_val jsonb)
RETURNS numeric
LANGUAGE plpgsql IMMUTABLE AS
$$
DECLARE
    v_kind text;
    v_raw text;
BEGIN
    IF in_val IS NULL OR jsonb_typeof(in_val) = 'null' THEN
        RETURN NULL;
    END IF;
    IF jsonb_typeof(in_val) = 'number' THEN
        v_raw := btrim(in_val #>> '{}');
        IF v_raw ~ '^[+-]?([0-9]+([.][0-9]*)?|[.][0-9]+)([eE][+-]?[0-9]+)?$' THEN
            RETURN v_raw::numeric;
        END IF;
        RETURN NULL;
    END IF;
    IF jsonb_typeof(in_val) = 'object' AND in_val ? 'kind' THEN
        v_kind := in_val->>'kind';
        IF v_kind = 'null' OR jsonb_typeof(in_val->'raw') = 'null' THEN
            RETURN NULL;
        END IF;
        IF v_kind IN ('decimal', 'integer') THEN
            v_raw := btrim(coalesce(in_val->>'raw', ''));
            -- SKM-08: Reject 'NaN', 'Infinity', '-Infinity' strictly!
            IF v_raw ~ '^[+-]?([0-9]+([.][0-9]*)?|[.][0-9]+)([eE][+-]?[0-9]+)?$' THEN
                RETURN v_raw::numeric;
            END IF;
        END IF;
        RETURN NULL;
    END IF;
    IF jsonb_typeof(in_val) = 'string' THEN
        v_raw := btrim(coalesce(in_val #>> '{}', ''));
        IF v_raw ~ '^[+-]?([0-9]+([.][0-9]*)?|[.][0-9]+)([eE][+-]?[0-9]+)?$' THEN
            RETURN v_raw::numeric;
        END IF;
    END IF;
    RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION a_skd_json_to_numeric(jsonb) FROM PUBLIC, r1_runtime;

CREATE OR REPLACE FUNCTION a_skd_numeric_to_typed(in_num numeric)
RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE AS
$$
DECLARE
    v_text text;
BEGIN
    IF in_num IS NULL THEN
        RETURN a_skd_typed_null();
    END IF;
    v_text := in_num::text;
    IF position('.' IN v_text) > 0 THEN
        v_text := rtrim(rtrim(v_text, '0'), '.');
    END IF;
    IF v_text = '-0' OR v_text = '' THEN
        v_text := '0';
    END IF;
    RETURN jsonb_build_object('kind', 'decimal', 'raw', v_text);
END;
$$;
REVOKE ALL ON FUNCTION a_skd_numeric_to_typed(numeric) FROM PUBLIC, r1_runtime;

CREATE OR REPLACE FUNCTION a_skd_div_exact(in_num numeric, in_den numeric, in_scale integer DEFAULT 27)
RETURNS numeric
LANGUAGE plpgsql IMMUTABLE AS
$$
DECLARE
    v_neg boolean;
    v_num_abs numeric;
    v_den_abs numeric;
    v_factor numeric;
    v_q numeric;
    v_r numeric;
    v_digits text;
    v_pad text;
BEGIN
    IF in_num IS NULL OR in_den IS NULL OR in_den = 0 THEN
        RETURN NULL;
    END IF;
    v_neg := (in_num < 0) <> (in_den < 0);
    v_num_abs := abs(in_num);
    v_den_abs := abs(in_den);
    v_factor := ('1' || repeat('0', in_scale))::numeric;
    v_q := div(v_num_abs * v_factor, v_den_abs);
    v_r := mod(v_num_abs * v_factor, v_den_abs);
    IF v_r * 2 >= v_den_abs THEN
        v_q := v_q + 1;
    END IF;
    IF v_q = 0 THEN
        RETURN 0::numeric;
    END IF;
    v_digits := trunc(v_q, 0)::text;
    IF in_scale <= 0 THEN
        RETURN (CASE WHEN v_neg THEN '-' ELSE '' END || v_digits)::numeric;
    END IF;
    v_pad := CASE WHEN length(v_digits) < in_scale + 1 THEN lpad(v_digits, in_scale + 1, '0') ELSE v_digits END;
    RETURN (
        CASE WHEN v_neg THEN '-' ELSE '' END ||
        substr(v_pad, 1, length(v_pad) - in_scale) || '.' ||
        substr(v_pad, length(v_pad) - in_scale + 1)
    )::numeric;
END;
$$;
REVOKE ALL ON FUNCTION a_skd_div_exact(numeric, numeric, integer) FROM PUBLIC, r1_runtime;

CREATE OR REPLACE FUNCTION a_skd_eval_row(in_ast jsonb, in_row jsonb)
RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE AS
$$
DECLARE
    v_kind text := in_ast->>'kind';
    v_op text;
    v_l numeric;
    v_r numeric;
    v_v numeric;
    v_field_val jsonb;
BEGIN
    IF in_ast IS NULL OR v_kind IS NULL THEN
        RETURN a_skd_typed_null();
    END IF;

    IF v_kind = 'literal' THEN
        RETURN coalesce(in_ast->'value', a_skd_typed_null());
    END IF;

    IF v_kind = 'field' THEN
        IF in_row IS NULL THEN RETURN a_skd_typed_null(); END IF;
        IF NOT (in_row ? (in_ast->>'path')) THEN
            RAISE EXCEPTION 'Missing formula field %', in_ast->>'path';
        END IF;
        v_field_val := in_row->(in_ast->>'path');
        IF jsonb_typeof(v_field_val) = 'null' THEN
            RETURN a_skd_typed_null();
        END IF;
        IF jsonb_typeof(v_field_val) = 'object' AND v_field_val ? 'kind' THEN
            RETURN v_field_val;
        END IF;
        IF jsonb_typeof(v_field_val) = 'number' THEN
            RETURN a_skd_numeric_to_typed((v_field_val #>> '{}')::numeric);
        END IF;
        IF jsonb_typeof(v_field_val) = 'boolean' THEN
            RETURN jsonb_build_object('kind', 'boolean', 'raw', v_field_val);
        END IF;
        RETURN jsonb_build_object('kind', 'string', 'raw', v_field_val #>> '{}');
    END IF;

    IF v_kind = 'unary' THEN
        v_v := a_skd_json_to_numeric(a_skd_eval_row(in_ast->'operand', in_row));
        IF v_v IS NULL THEN RETURN a_skd_typed_null(); END IF;
        RETURN a_skd_numeric_to_typed(-v_v);
    END IF;

    IF v_kind = 'binary' THEN
        v_op := in_ast->>'op';
        v_l := a_skd_json_to_numeric(a_skd_eval_row(in_ast->'left', in_row));
        v_r := a_skd_json_to_numeric(a_skd_eval_row(in_ast->'right', in_row));
        IF v_l IS NULL OR v_r IS NULL THEN
            RETURN a_skd_typed_null();
        END IF;
        IF v_op = '+' THEN RETURN a_skd_numeric_to_typed(v_l + v_r);
        ELSIF v_op = '-' THEN RETURN a_skd_numeric_to_typed(v_l - v_r);
        ELSIF v_op = '*' THEN RETURN a_skd_numeric_to_typed(v_l * v_r);
        ELSIF v_op = '/' THEN
            IF v_r = 0 THEN RETURN a_skd_typed_null(); END IF;
            RETURN a_skd_numeric_to_typed(a_skd_div_exact(v_l, v_r, 27));
        END IF;
        RETURN a_skd_typed_null();
    END IF;

    RAISE EXCEPTION 'Unsupported node kind in a_skd_eval_row: %', v_kind;
END;
$$;
REVOKE ALL ON FUNCTION a_skd_eval_row(jsonb, jsonb) FROM PUBLIC, r1_runtime;

CREATE OR REPLACE FUNCTION a_skd_eval_agg(in_ast jsonb, in_rows jsonb)
RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE AS
$$
DECLARE
    v_kind text := in_ast->>'kind';
    v_op text;
    v_fn text;
    v_l numeric;
    v_r numeric;
    v_v numeric;
    v_row jsonb;
    v_ev jsonb;
    v_num numeric;
    v_sum numeric := 0;
    v_cnt bigint := 0;
    v_any boolean := false;
    v_min_num numeric := NULL;
    v_max_num numeric := NULL;
    v_min_txt text := NULL;
    v_max_txt text := NULL;
    v_min_val jsonb := NULL;
    v_max_val jsonb := NULL;
    v_distinct text[] := ARRAY[]::text[];
    v_key text;
    v_row_count integer;
BEGIN
    IF in_ast IS NULL OR v_kind IS NULL THEN
        RETURN a_skd_typed_null();
    END IF;

    IF v_kind = 'literal' THEN
        RETURN coalesce(in_ast->'value', a_skd_typed_null());
    END IF;

    IF in_rows IS NULL OR jsonb_typeof(in_rows) <> 'array' THEN
        RETURN a_skd_typed_null();
    END IF;
    v_row_count := jsonb_array_length(in_rows);

    IF v_kind = 'field' THEN
        IF v_row_count = 0 THEN RETURN a_skd_typed_null(); END IF;
        RETURN a_skd_eval_row(in_ast, in_rows->0);
    END IF;

    IF v_kind = 'unary' THEN
        v_v := a_skd_json_to_numeric(a_skd_eval_agg(in_ast->'operand', in_rows));
        IF v_v IS NULL THEN RETURN a_skd_typed_null(); END IF;
        RETURN a_skd_numeric_to_typed(-v_v);
    END IF;

    IF v_kind = 'binary' THEN
        v_op := in_ast->>'op';
        v_l := a_skd_json_to_numeric(a_skd_eval_agg(in_ast->'left', in_rows));
        v_r := a_skd_json_to_numeric(a_skd_eval_agg(in_ast->'right', in_rows));
        IF v_l IS NULL OR v_r IS NULL THEN
            RETURN a_skd_typed_null();
        END IF;
        IF v_op = '+' THEN RETURN a_skd_numeric_to_typed(v_l + v_r);
        ELSIF v_op = '-' THEN RETURN a_skd_numeric_to_typed(v_l - v_r);
        ELSIF v_op = '*' THEN RETURN a_skd_numeric_to_typed(v_l * v_r);
        ELSIF v_op = '/' THEN
            IF v_r = 0 THEN RETURN a_skd_typed_null(); END IF;
            RETURN a_skd_numeric_to_typed(a_skd_div_exact(v_l, v_r, 27));
        END IF;
        RETURN a_skd_typed_null();
    END IF;

    IF v_kind = 'agg' THEN
        IF v_row_count = 0 THEN
            RETURN a_skd_typed_null();
        END IF;
        v_fn := in_ast->>'fn';
        FOR v_row IN SELECT value FROM jsonb_array_elements(in_rows)
        LOOP
            v_ev := a_skd_eval_row(in_ast->'arg', v_row);
            IF v_ev IS NULL OR v_ev->>'kind' = 'null' OR jsonb_typeof(v_ev->'raw') = 'null' THEN
                CONTINUE;
            END IF;

            IF v_fn = 'count' THEN
                v_cnt := v_cnt + 1;
            ELSIF v_fn = 'count_distinct' THEN
                -- SKM-15: Normalize numeric values so 1, 1.0, 1.00, -0.0 count as one distinct value.
                IF v_ev->>'kind' IN ('decimal', 'integer') THEN
                    v_num := a_skd_json_to_numeric(v_ev);
                    v_key := CASE WHEN v_num IS NOT NULL
                                  THEN 'num:' || CASE WHEN v_num = 0 THEN '0' ELSE trim_scale(v_num)::text END
                                  ELSE coalesce(v_ev->>'kind', '') || ':' || coalesce(v_ev->>'raw', '') END;
                ELSE
                    v_key := coalesce(v_ev->>'kind', '') || ':' || coalesce(v_ev->>'raw', '');
                END IF;
                IF NOT (v_key = ANY(v_distinct)) THEN
                    v_distinct := array_append(v_distinct, v_key);
                END IF;
            ELSIF v_fn IN ('sum', 'avg') THEN
                v_num := a_skd_json_to_numeric(v_ev);
                IF v_num IS NOT NULL THEN
                    v_sum := v_sum + v_num;
                    v_cnt := v_cnt + 1;
                    v_any := true;
                END IF;
            ELSIF v_fn IN ('min', 'max') THEN
                v_num := a_skd_json_to_numeric(v_ev);
                IF v_num IS NOT NULL THEN
                    IF v_fn = 'min' AND (v_min_num IS NULL OR v_num < v_min_num) THEN
                        v_min_num := v_num;
                        v_min_val := v_ev;
                    ELSIF v_fn = 'max' AND (v_max_num IS NULL OR v_num > v_max_num) THEN
                        v_max_num := v_num;
                        v_max_val := v_ev;
                    END IF;
                ELSE
                    v_key := coalesce(v_ev->>'raw', '');
                    IF v_fn = 'min' AND (v_min_txt IS NULL OR v_key < v_min_txt) THEN
                        v_min_txt := v_key;
                        v_min_val := v_ev;
                    ELSIF v_fn = 'max' AND (v_max_txt IS NULL OR v_key > v_max_txt) THEN
                        v_max_txt := v_key;
                        v_max_val := v_ev;
                    END IF;
                END IF;
            ELSE
                RAISE EXCEPTION 'Unsupported aggregate function in a_skd_eval_agg: %', v_fn;
            END IF;
        END LOOP;

        IF v_fn = 'count' THEN
            RETURN jsonb_build_object('kind', 'integer', 'raw', v_cnt);
        ELSIF v_fn = 'count_distinct' THEN
            RETURN jsonb_build_object('kind', 'integer', 'raw', cardinality(v_distinct));
        ELSIF v_fn = 'sum' THEN
            IF NOT v_any THEN RETURN a_skd_typed_null(); END IF;
            RETURN a_skd_numeric_to_typed(v_sum);
        ELSIF v_fn = 'avg' THEN
            IF v_cnt = 0 THEN RETURN a_skd_typed_null(); END IF;
            RETURN a_skd_numeric_to_typed(a_skd_div_exact(v_sum, v_cnt::numeric, 27));
        ELSIF v_fn = 'min' THEN
            RETURN coalesce(v_min_val, a_skd_typed_null());
        ELSIF v_fn = 'max' THEN
            RETURN coalesce(v_max_val, a_skd_typed_null());
        END IF;
    END IF;

    RETURN a_skd_typed_null();
END;
$$;
REVOKE ALL ON FUNCTION a_skd_eval_agg(jsonb, jsonb) FROM PUBLIC, r1_runtime;

-- ---------------------------------------------------------------------------
-- 5. Filter Validation, Recursive Evaluation & Helpers
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION a_skd_unwrap_value(in_val jsonb)
RETURNS jsonb
LANGUAGE sql IMMUTABLE AS
$$
    SELECT CASE
        WHEN in_val IS NULL OR jsonb_typeof(in_val) = 'null' THEN 'null'::jsonb
        WHEN jsonb_typeof(in_val) = 'object' AND in_val ? 'kind' AND in_val ? 'raw' THEN
            CASE WHEN in_val->>'kind' = 'null' THEN 'null'::jsonb ELSE in_val->'raw' END
        ELSE in_val
    END;
$$;
REVOKE ALL ON FUNCTION a_skd_unwrap_value(jsonb) FROM PUBLIC, r1_runtime;

CREATE OR REPLACE FUNCTION a_skd_filter_scalar(in_val jsonb)
RETURNS text
LANGUAGE sql IMMUTABLE AS
$$
    SELECT CASE
        WHEN in_val IS NULL OR jsonb_typeof(in_val) = 'null' THEN NULL
        WHEN jsonb_typeof(in_val) = 'object' AND in_val ? 'raw' THEN
            CASE WHEN in_val->>'kind' = 'null' THEN NULL ELSE in_val->>'raw' END
        ELSE in_val #>> '{}'
    END;
$$;
REVOKE ALL ON FUNCTION a_skd_filter_scalar(jsonb) FROM PUBLIC, r1_runtime;

CREATE OR REPLACE FUNCTION a_skd_validate_filters(in_filters jsonb, in_public_fields jsonb)
RETURNS text
LANGUAGE plpgsql IMMUTABLE AS
$$
DECLARE
    v_flt jsonb;
    v_op text;
    v_field text;
    v_right_field text;
    v_param_name text;
    v_pub jsonb;
    v_right_pub jsonb;
    v_err text;
    v_kind text;
    v_literal jsonb;
    v_raw text;
    v_valid_ops text[] := ARRAY[
        'eq','ne','lt','le','gt','ge',
        'in','not_in',
        'like','not_like','contains','not_contains','begins_with','not_begins_with',
        'in_hierarchy','not_in_hierarchy','in_list_by_hierarchy','not_in_list_by_hierarchy',
        'is_null','is_not_null'
    ];
BEGIN
    IF in_filters IS NULL OR jsonb_typeof(in_filters) <> 'array' THEN
        RETURN NULL;
    END IF;
    FOR v_flt IN SELECT value FROM jsonb_array_elements(in_filters)
    LOOP
        IF jsonb_typeof(v_flt) <> 'object' THEN
            RETURN 'Invalid filter expression entry.';
        END IF;
        IF coalesce((v_flt->>'use')::boolean, true) = false THEN
            CONTINUE;
        END IF;
        IF v_flt->>'kind' = 'group' THEN
            IF coalesce(v_flt->>'logic', '') NOT IN ('and', 'or', 'not') THEN
                RETURN format('Unsupported filter group logic: %s', coalesce(v_flt->>'logic', '<NULL>'));
            END IF;
            v_err := a_skd_validate_filters(v_flt->'items', in_public_fields);
            IF v_err IS NOT NULL THEN RETURN v_err; END IF;
            CONTINUE;
        END IF;
        v_op := coalesce(nullif(btrim(v_flt->>'op'), ''), 'eq');
        IF NOT (v_op = ANY(v_valid_ops)) THEN
            RETURN format('Unsupported filter operator: %s', v_op);
        END IF;
        v_field := btrim(coalesce(v_flt->>'field', ''));
        IF v_field = '' THEN
            RETURN 'Filter field name cannot be empty.';
        END IF;
        v_right_field := nullif(btrim(coalesce(v_flt->>'rightField', '')), '');
        v_param_name := nullif(btrim(coalesce(v_flt->>'paramName', '')), '');
        IF in_public_fields IS NOT NULL AND jsonb_typeof(in_public_fields) = 'array' THEN
            SELECT pf INTO v_pub
              FROM jsonb_array_elements(in_public_fields) pf
             WHERE pf->>'dataPath' = v_field OR pf->>'field' = v_field OR pf->>'path' = v_field
             LIMIT 1;
            IF v_pub IS NULL THEN
                RETURN format('Unknown or non-public filter field: %s', v_field);
            END IF;
            v_kind := coalesce(v_pub->>'scalarKind', v_pub->>'kind');
            IF v_op IN ('like','not_like','contains','not_contains','begins_with','not_begins_with')
               AND v_kind NOT IN ('string','text') THEN
                RETURN format('%s needs a text field, not %s.', upper(v_op), v_field);
            END IF;
            IF v_right_field IS NOT NULL THEN
                -- SKV-07: Validate rightField exists in public_fields and is not restricted for conditions
                SELECT pf INTO v_right_pub
                  FROM jsonb_array_elements(in_public_fields) pf
                 WHERE pf->>'dataPath' = v_right_field OR pf->>'field' = v_right_field OR pf->>'path' = v_right_field
                 LIMIT 1;
                IF v_right_pub IS NULL THEN
                    RETURN format('Unknown or non-public right filter field: %s', v_right_field);
                END IF;
                IF coalesce((v_right_pub->'restrictions'->>'condition')::boolean, true) = false THEN
                    RETURN format('Filtering is restricted for field: %s', v_right_field);
                END IF;
            ELSIF v_param_name IS NOT NULL THEN
                -- SKV-07 + SKV2-04: paramName references a report parameter evaluated at runtime (Unicode-safe, incl. Cyrillic)
                IF v_param_name !~ '^[A-Za-z_\u0080-\uD7FF\uE000-\uFFFD][A-Za-z0-9_$\u0080-\uD7FF\uE000-\uFFFD]*$' THEN
                    RETURN format('Invalid filter parameter name: %s', v_param_name);
                END IF;
            ELSE
                IF v_op IN ('in','not_in','in_list_by_hierarchy','not_in_list_by_hierarchy')
                   AND jsonb_typeof(v_flt->'value') IS DISTINCT FROM 'array' THEN
                    RETURN format('Choose a list of values for %s.',v_field);
                END IF;
                IF v_op NOT IN ('is_null','is_not_null') THEN
                    FOR v_literal IN SELECT value FROM jsonb_array_elements(
                        CASE WHEN v_op IN ('in','not_in','in_list_by_hierarchy','not_in_list_by_hierarchy') THEN v_flt->'value' ELSE jsonb_build_array(v_flt->'value') END) LOOP
                        v_raw:=a_skd_unwrap_value(v_literal) #>> '{}';
                        IF v_raw IS NULL OR
                            (v_kind IN ('decimal','integer') AND (v_raw !~ '^[+-]?([0-9]+([.][0-9]*)?|[.][0-9]+)$'
                              OR (v_kind='integer' AND NOT pg_input_is_valid(v_raw,'bigint')))) OR
                            (v_kind IN ('date','timestamp','boolean') AND NOT pg_input_is_valid(v_raw,v_kind)) OR
                            ((v_flt ? 'groupField' OR v_literal->>'kind' IN ('date','timestamp')) AND v_literal ? 'kind' AND v_literal->>'kind' <> v_kind AND
                              NOT (v_kind IN ('decimal','integer') AND v_literal->>'kind' IN ('decimal','integer')) AND
                              NOT (v_kind = 'timestamp' AND v_literal->>'kind' = 'date' AND pg_input_is_valid(v_raw, 'date'))) THEN
                            RETURN format('Enter a valid %s value for %s.',v_kind,v_field);
                        END IF;
                    END LOOP;
                END IF;
            END IF;
            IF coalesce((v_pub->'restrictions'->>'condition')::boolean, true) = false THEN
                RETURN format('Filtering is restricted for field: %s', v_field);
            END IF;
        END IF;
    END LOOP;
    RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION a_skd_validate_filters(jsonb, jsonb) FROM PUBLIC, r1_runtime;

-- Bind legacy unwrapped values to the source field before mapping filters to a
-- drill target. A source day remains a day even on a timestamp movement column.
CREATE OR REPLACE FUNCTION a_skd_typed_filters(filters jsonb, fields jsonb)
RETURNS jsonb LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE
    result jsonb := '[]';
    item jsonb;
    kind text;
    val jsonb;
BEGIN
    FOR item IN SELECT value FROM jsonb_array_elements(filters) LOOP
        IF NOT coalesce((item->>'use')::boolean,true) THEN
            result := result || jsonb_build_array(item);
            CONTINUE;
        END IF;
        IF item->>'kind' = 'group' THEN
            item := jsonb_set(item,'{items}',a_skd_typed_filters(item->'items',fields));
        ELSIF item ? 'value' THEN
            SELECT coalesce(f->>'scalarKind',f->>'kind') INTO kind FROM jsonb_array_elements(fields) f
             WHERE btrim(item->>'field') IN (f->>'dataPath',f->>'field',f->>'path') LIMIT 1;
            IF kind IN ('date','timestamp') THEN
                IF item->>'op' IN ('in','not_in','in_list_by_hierarchy','not_in_list_by_hierarchy') THEN
                    SELECT coalesce(jsonb_agg(jsonb_build_object(
                        'kind', CASE WHEN kind = 'timestamp' AND jsonb_typeof(x) = 'object' AND x->>'kind' = 'date' THEN 'date' ELSE kind END,
                        'raw', a_skd_unwrap_value(x)
                    )),'[]')
                      INTO val FROM jsonb_array_elements(item->'value') x;
                ELSE
                    val := jsonb_build_object(
                        'kind', CASE WHEN kind = 'timestamp' AND jsonb_typeof(item->'value') = 'object' AND item->'value'->>'kind' = 'date' THEN 'date' ELSE kind END,
                        'raw', a_skd_unwrap_value(item->'value')
                    );
                END IF;
                item := jsonb_set(item,'{value}',val);
            END IF;
        END IF;
        result := result || jsonb_build_array(item);
    END LOOP;
    RETURN result;
END $$;
REVOKE ALL ON FUNCTION a_skd_typed_filters(jsonb,jsonb) FROM PUBLIC, r1_runtime;

DROP FUNCTION IF EXISTS a_skd_row_matches_filter_item(jsonb, jsonb) CASCADE;
CREATE OR REPLACE FUNCTION a_skd_row_matches_filter_item(
    in_row jsonb,
    in_flt jsonb,
    in_params jsonb DEFAULT '{}'::jsonb
) RETURNS boolean
LANGUAGE plpgsql IMMUTABLE AS
$$
DECLARE
    v_logic text;
    v_item jsonb;
    v_any_active boolean := false;
    v_field text;
    v_right_field text;
    v_param_name text;
    v_op text;
    v_lhs jsonb;
    v_rhs jsonb;
    v_rhs_typed jsonb;
    v_lnum numeric;
    v_rnum numeric;
    v_ltxt text;
    v_rtxt text;
    v_elem jsonb;
    v_cmp integer;
    v_found boolean;
    v_temporal_kind text;
BEGIN
    IF in_flt IS NULL OR jsonb_typeof(in_flt) <> 'object' THEN
        RETURN true;
    END IF;
    IF coalesce((in_flt->>'use')::boolean, true) = false THEN
        RETURN true;
    END IF;

    -- Recursive logical group: and / or / not
    IF in_flt->>'kind' = 'group' THEN
        v_logic := coalesce(in_flt->>'logic', 'and');
        IF jsonb_typeof(in_flt->'items') <> 'array' THEN
            RETURN true;
        END IF;
        IF v_logic = 'and' THEN
            FOR v_item IN SELECT value FROM jsonb_array_elements(in_flt->'items')
            LOOP
                IF coalesce((v_item->>'use')::boolean, true) = false THEN CONTINUE; END IF;
                IF NOT a_skd_row_matches_filter_item(in_row, v_item, in_params) THEN
                    RETURN false;
                END IF;
            END LOOP;
            RETURN true;
        ELSIF v_logic = 'or' THEN
            FOR v_item IN SELECT value FROM jsonb_array_elements(in_flt->'items')
            LOOP
                IF coalesce((v_item->>'use')::boolean, true) = false THEN CONTINUE; END IF;
                v_any_active := true;
                IF a_skd_row_matches_filter_item(in_row, v_item, in_params) THEN
                    RETURN true;
                END IF;
            END LOOP;
            RETURN NOT v_any_active;
        ELSIF v_logic = 'not' THEN
            FOR v_item IN SELECT value FROM jsonb_array_elements(in_flt->'items')
            LOOP
                IF coalesce((v_item->>'use')::boolean, true) = false THEN CONTINUE; END IF;
                v_any_active := true;
                IF NOT a_skd_row_matches_filter_item(in_row, v_item, in_params) THEN
                    RETURN true;
                END IF;
            END LOOP;
            RETURN NOT v_any_active;
        ELSE
            RAISE EXCEPTION 'Unsupported filter group logic: %', v_logic;
        END IF;
    END IF;

    v_field := in_flt->>'field';
    v_op := coalesce(nullif(btrim(in_flt->>'op'), ''), 'eq');
    IF NOT in_row ? v_field THEN RAISE EXCEPTION 'Missing filter field %', v_field; END IF;
    v_lhs := a_skd_unwrap_value(in_row->v_field);

    IF v_op = 'is_null' THEN
        RETURN v_lhs IS NULL OR jsonb_typeof(v_lhs) = 'null';
    ELSIF v_op = 'is_not_null' THEN
        RETURN v_lhs IS NOT NULL AND jsonb_typeof(v_lhs) <> 'null';
    END IF;

    IF v_lhs IS NULL OR jsonb_typeof(v_lhs) = 'null' THEN
        RETURN false;
    END IF;

    v_ltxt := v_lhs #>> '{}';

    -- SKV-07: True hierarchical membership via pre-expanded RLS descendant set!
    IF v_op IN ('in_hierarchy', 'not_in_hierarchy', 'in_list_by_hierarchy', 'not_in_list_by_hierarchy')
       AND (in_flt ? '_expandedHierarchy') AND jsonb_typeof(in_flt->'_expandedHierarchy') = 'array' THEN
        v_found := (in_flt->'_expandedHierarchy') ? v_ltxt;
        RETURN CASE WHEN v_op IN ('in_hierarchy', 'in_list_by_hierarchy') THEN v_found ELSE NOT v_found END;
    END IF;

    -- SKV-07: Resolve RHS from rightField, paramName, or literal value
    v_right_field := nullif(btrim(coalesce(in_flt->>'rightField', '')), '');
    v_param_name := nullif(btrim(coalesce(in_flt->>'paramName', '')), '');
    IF v_right_field IS NOT NULL THEN
        IF NOT in_row ? v_right_field THEN RAISE EXCEPTION 'Missing filter rightField %', v_right_field; END IF;
        v_rhs_typed := in_row->v_right_field;
    ELSIF v_param_name IS NOT NULL THEN
        v_rhs_typed := coalesce(in_params->v_param_name, 'null'::jsonb);
    ELSE
        v_rhs_typed := in_flt->'value';
    END IF;
    v_rhs := v_rhs_typed;

    IF v_op IN ('in', 'not_in', 'in_list_by_hierarchy', 'not_in_list_by_hierarchy') THEN
        FOR v_elem IN SELECT value FROM jsonb_array_elements(
            CASE WHEN jsonb_typeof(v_rhs)='array' THEN v_rhs ELSE jsonb_build_array(v_rhs) END)
        LOOP
            IF a_skd_row_matches_filter_item(
                in_row,
                (in_flt - 'rightField' - 'paramName' - '_expandedHierarchy') || jsonb_build_object('op','eq','value',v_elem),
                in_params
            ) THEN
                RETURN v_op IN ('in', 'in_list_by_hierarchy');
            END IF;
        END LOOP;
        RETURN v_op IN ('not_in', 'not_in_list_by_hierarchy');
    END IF;

    v_rhs := a_skd_unwrap_value(v_rhs);
    IF v_rhs IS NULL OR jsonb_typeof(v_rhs) = 'null' THEN
        RETURN false;
    END IF;

    v_rtxt := v_rhs #>> '{}';
    v_temporal_kind := CASE
        WHEN jsonb_typeof(v_rhs_typed) = 'object' AND v_rhs_typed->>'kind' IN ('date','timestamp') THEN v_rhs_typed->>'kind'
        WHEN jsonb_typeof(in_row->v_field) = 'object' AND in_row->v_field->>'kind' IN ('date','timestamp') THEN in_row->v_field->>'kind'
        ELSE NULL
    END;
    IF v_temporal_kind IN ('date','timestamp') THEN
        -- Casting local movement time to date selects [midnight, next midnight).
        -- An exact timestamp, including a fractional second, stays exact.
        v_cmp := CASE WHEN v_temporal_kind = 'date'
                      THEN date_cmp(v_ltxt::timestamp::date, v_rtxt::date)
                      ELSE timestamp_cmp(v_ltxt::timestamp, v_rtxt::timestamp) END;
        RETURN CASE v_op WHEN 'eq' THEN v_cmp = 0 WHEN 'ne' THEN v_cmp <> 0
                         WHEN 'lt' THEN v_cmp < 0 WHEN 'le' THEN v_cmp <= 0
                         WHEN 'gt' THEN v_cmp > 0 WHEN 'ge' THEN v_cmp >= 0 ELSE false END;
    END IF;

    -- SKM-08: Column kind governs comparison semantics: non-numeric columns (string/text/ref/uuid/boolean)
    -- NEVER coerce to numeric ('001' <> '1'), while numeric columns compare numerically (2.00 = 2).
    IF jsonb_typeof(in_row->v_field) = 'string'
       OR (jsonb_typeof(in_row->v_field) = 'object' AND in_row->v_field->>'kind' IN ('string','text','ref','uuid','boolean')) THEN
        v_lnum := NULL;
        v_rnum := NULL;
    ELSE
        v_lnum := a_skd_json_to_numeric(v_lhs);
        v_rnum := a_skd_json_to_numeric(v_rhs);
    END IF;
    IF v_op = 'like' THEN
        RETURN v_ltxt ILIKE v_rtxt;
    ELSIF v_op = 'not_like' THEN
        RETURN NOT (v_ltxt ILIKE v_rtxt);
    ELSIF v_op = 'contains' THEN
        RETURN position(lower(v_rtxt) in lower(v_ltxt)) > 0;
    ELSIF v_op = 'not_contains' THEN
        RETURN position(lower(v_rtxt) in lower(v_ltxt)) = 0;
    ELSIF v_op = 'begins_with' THEN
        RETURN lower(v_ltxt) LIKE replace(replace(replace(lower(v_rtxt), E'\\', E'\\\\'), '%', E'\\%'), '_', E'\\_') || '%' ESCAPE E'\\';
    ELSIF v_op = 'not_begins_with' THEN
        RETURN NOT (lower(v_ltxt) LIKE replace(replace(replace(lower(v_rtxt), E'\\', E'\\\\'), '%', E'\\%'), '_', E'\\_') || '%' ESCAPE E'\\');
    ELSIF v_op = 'in_hierarchy' THEN
        RETURN v_ltxt IS NOT DISTINCT FROM v_rtxt;
    ELSIF v_op = 'not_in_hierarchy' THEN
        RETURN v_ltxt IS DISTINCT FROM v_rtxt;
    END IF;

    IF v_lnum IS NOT NULL AND v_rnum IS NOT NULL THEN
        IF v_op = 'eq' THEN RETURN v_lnum = v_rnum;
        ELSIF v_op = 'ne' THEN RETURN v_lnum <> v_rnum;
        ELSIF v_op = 'lt' THEN RETURN v_lnum < v_rnum;
        ELSIF v_op = 'le' THEN RETURN v_lnum <= v_rnum;
        ELSIF v_op = 'gt' THEN RETURN v_lnum > v_rnum;
        ELSIF v_op = 'ge' THEN RETURN v_lnum >= v_rnum;
        END IF;
    ELSE
        IF v_op = 'eq' THEN RETURN v_ltxt IS NOT DISTINCT FROM v_rtxt;
        ELSIF v_op = 'ne' THEN RETURN v_ltxt IS DISTINCT FROM v_rtxt;
        ELSIF v_op = 'lt' THEN RETURN v_ltxt < v_rtxt;
        ELSIF v_op = 'le' THEN RETURN v_ltxt <= v_rtxt;
        ELSIF v_op = 'gt' THEN RETURN v_ltxt > v_rtxt;
        ELSIF v_op = 'ge' THEN RETURN v_ltxt >= v_rtxt;
        END IF;
    END IF;

    RAISE EXCEPTION 'Unsupported filter operator: %', v_op;
END;
$$;
REVOKE ALL ON FUNCTION a_skd_row_matches_filter_item(jsonb, jsonb, jsonb) FROM PUBLIC, r1_runtime;

DROP FUNCTION IF EXISTS a_skd_row_matches_filters(jsonb, jsonb) CASCADE;
CREATE OR REPLACE FUNCTION a_skd_row_matches_filters(
    in_row jsonb,
    in_filters jsonb,
    in_params jsonb DEFAULT '{}'::jsonb
) RETURNS boolean
LANGUAGE plpgsql IMMUTABLE AS
$$
DECLARE
    v_flt jsonb;
BEGIN
    IF in_filters IS NULL OR jsonb_typeof(in_filters) <> 'array' OR jsonb_array_length(in_filters) = 0 THEN
        RETURN true;
    END IF;
    FOR v_flt IN SELECT value FROM jsonb_array_elements(in_filters)
    LOOP
        IF NOT a_skd_row_matches_filter_item(in_row, v_flt, in_params) THEN
            RETURN false;
        END IF;
    END LOOP;
    RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION a_skd_row_matches_filters(jsonb, jsonb, jsonb) FROM PUBLIC, r1_runtime;

CREATE OR REPLACE FUNCTION a_skd_new_opaque_token(in_prefix text)
RETURNS text
LANGUAGE sql VOLATILE AS
$$
    SELECT in_prefix || pg_catalog.encode(
        pg_catalog.sha256(
            pg_catalog.convert_to(
                pg_catalog.gen_random_uuid()::text || ':' ||
                pg_catalog.clock_timestamp()::text || ':' ||
                pg_catalog.random()::text,
                'UTF8'
            )
        ),
        'hex'
    );
$$;
REVOKE ALL ON FUNCTION a_skd_new_opaque_token(text) FROM PUBLIC, r1_runtime;

-- SKM-09: Recursively flatten top-level and nested AND-group active conditions.
CREATE OR REPLACE FUNCTION a_skd_flatten_and_conditions(in_filters jsonb)
RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE AS
$$
DECLARE
    v_out jsonb := '[]'::jsonb;
    v_item jsonb;
BEGIN
    IF in_filters IS NULL OR jsonb_typeof(in_filters) <> 'array' THEN
        RETURN '[]'::jsonb;
    END IF;
    FOR v_item IN SELECT value FROM jsonb_array_elements(in_filters)
    LOOP
        IF jsonb_typeof(v_item) <> 'object' THEN CONTINUE; END IF;
        IF coalesce((v_item->>'use')::boolean, true) = false THEN CONTINUE; END IF;
        IF v_item->>'kind' = 'group' THEN
            IF coalesce(v_item->>'logic', 'and') = 'and' THEN
                v_out := v_out || a_skd_flatten_and_conditions(v_item->'items');
            END IF;
        ELSE
            v_out := v_out || jsonb_build_array(v_item);
        END IF;
    END LOOP;
    RETURN v_out;
END;
$$;
REVOKE ALL ON FUNCTION a_skd_flatten_and_conditions(jsonb) FROM PUBLIC, r1_runtime;

-- SKM-09: Recursive AND-group + all-operator fixed vs user filter conflict check.
CREATE OR REPLACE FUNCTION a_skd_check_fixed_filter_conflict(in_fixed jsonb, in_user jsonb)
RETURNS text
LANGUAGE plpgsql IMMUTABLE AS
$$
DECLARE
    v_flat_fixed jsonb;
    v_flat_user jsonb;
    v_f jsonb;
    v_u jsonb;
    v_fop text;
    v_uop text;
    v_fval text;
    v_uval text;
    v_fnum numeric;
    v_unum numeric;
    v_flist text[];
    v_ulist text[];
BEGIN
    IF in_fixed IS NULL OR jsonb_typeof(in_fixed) <> 'array'
       OR in_user IS NULL OR jsonb_typeof(in_user) <> 'array' THEN
        RETURN NULL;
    END IF;
    v_flat_fixed := a_skd_flatten_and_conditions(in_fixed);
    v_flat_user := a_skd_flatten_and_conditions(in_user);

    FOR v_f IN SELECT value FROM jsonb_array_elements(v_flat_fixed)
    LOOP
        v_fop := coalesce(nullif(btrim(v_f->>'op'), ''), 'eq');
        FOR v_u IN SELECT value FROM jsonb_array_elements(v_flat_user)
        LOOP
            IF lower(coalesce(v_u->>'field', '')) <> lower(coalesce(v_f->>'field', '')) THEN
                CONTINUE;
            END IF;
            v_uop := coalesce(nullif(btrim(v_u->>'op'), ''), 'eq');

            -- Fixed eq X vs any contradicting user operator
            IF v_fop = 'eq' THEN
                v_fval := a_skd_filter_scalar(v_f->'value');
                IF v_uop = 'eq' THEN
                    v_uval := a_skd_filter_scalar(v_u->'value');
                    IF v_uval IS DISTINCT FROM v_fval THEN
                        RETURN format('Cannot apply fixed settings. Overlapping filter elements on %s.', v_f->>'field');
                    END IF;
                ELSIF v_uop = 'ne' THEN
                    v_uval := a_skd_filter_scalar(v_u->'value');
                    IF v_uval IS NOT DISTINCT FROM v_fval THEN
                        RETURN format('Cannot apply fixed settings. Contradictory ne filter on %s.', v_f->>'field');
                    END IF;
                ELSIF v_uop = 'is_null' AND v_fval IS NOT NULL THEN
                    RETURN format('Cannot apply fixed settings. Contradictory is_null filter on %s.', v_f->>'field');
                ELSIF v_uop IN ('in', 'in_list_by_hierarchy') AND jsonb_typeof(v_u->'value') = 'array' THEN
                    SELECT coalesce(array_agg(a_skd_filter_scalar(x)), ARRAY[]::text[]) INTO v_ulist
                      FROM jsonb_array_elements(v_u->'value') x;
                    IF NOT (v_fval = ANY(v_ulist)) THEN
                        RETURN format('Cannot apply fixed settings. User list filter excludes fixed value on %s.', v_f->>'field');
                    END IF;
                ELSIF v_uop IN ('not_in', 'not_in_list_by_hierarchy') AND jsonb_typeof(v_u->'value') = 'array' THEN
                    SELECT coalesce(array_agg(a_skd_filter_scalar(x)), ARRAY[]::text[]) INTO v_ulist
                      FROM jsonb_array_elements(v_u->'value') x;
                    IF v_fval = ANY(v_ulist) THEN
                        RETURN format('Cannot apply fixed settings. User exclusion list contradicts fixed value on %s.', v_f->>'field');
                    END IF;
                ELSIF v_uop IN ('lt', 'le', 'gt', 'ge') THEN
                    v_uval := a_skd_filter_scalar(v_u->'value');
                    v_fnum := a_skd_json_to_numeric(v_f->'value');
                    v_unum := a_skd_json_to_numeric(v_u->'value');
                    IF v_fnum IS NOT NULL AND v_unum IS NOT NULL THEN
                        IF (v_uop = 'lt' AND NOT (v_fnum < v_unum)) OR
                           (v_uop = 'le' AND NOT (v_fnum <= v_unum)) OR
                           (v_uop = 'gt' AND NOT (v_fnum > v_unum)) OR
                           (v_uop = 'ge' AND NOT (v_fnum >= v_unum)) THEN
                            RETURN format('Cannot apply fixed settings. Range filter contradicts fixed value on %s.', v_f->>'field');
                        END IF;
                    ELSIF v_fval IS NOT NULL AND v_uval IS NOT NULL THEN
                        IF (v_uop = 'lt' AND NOT (v_fval < v_uval)) OR
                           (v_uop = 'le' AND NOT (v_fval <= v_uval)) OR
                           (v_uop = 'gt' AND NOT (v_fval > v_uval)) OR
                           (v_uop = 'ge' AND NOT (v_fval >= v_uval)) THEN
                            RETURN format('Cannot apply fixed settings. Range filter contradicts fixed value on %s.', v_f->>'field');
                        END IF;
                    END IF;
                END IF;
            ELSIF v_fop = 'ne' THEN
                v_fval := a_skd_filter_scalar(v_f->'value');
                IF v_uop = 'eq' AND a_skd_filter_scalar(v_u->'value') IS NOT DISTINCT FROM v_fval THEN
                    RETURN format('Cannot apply fixed settings. Filter contradicts fixed ne condition on %s.', v_f->>'field');
                END IF;
            ELSIF v_fop = 'is_null' THEN
                IF v_uop IN ('is_not_null', 'eq', 'in', 'lt', 'le', 'gt', 'ge') THEN
                    RETURN format('Cannot apply fixed settings. Filter contradicts fixed is_null condition on %s.', v_f->>'field');
                END IF;
            ELSIF v_fop = 'is_not_null' THEN
                IF v_uop = 'is_null' THEN
                    RETURN format('Cannot apply fixed settings. Filter contradicts fixed is_not_null condition on %s.', v_f->>'field');
                END IF;
            ELSIF v_fop IN ('in', 'in_list_by_hierarchy') AND jsonb_typeof(v_f->'value') = 'array' THEN
                SELECT coalesce(array_agg(a_skd_filter_scalar(x)), ARRAY[]::text[]) INTO v_flist
                  FROM jsonb_array_elements(v_f->'value') x;
                IF v_uop = 'is_null' THEN
                    RETURN format('Cannot apply fixed settings. Contradictory is_null filter on %s.', v_f->>'field');
                ELSIF v_uop = 'eq' THEN
                    v_uval := a_skd_filter_scalar(v_u->'value');
                    IF NOT (v_uval = ANY(v_flist)) THEN
                        RETURN format('Cannot apply fixed settings. Filter value outside fixed list on %s.', v_f->>'field');
                    END IF;
                ELSIF v_uop IN ('in', 'in_list_by_hierarchy') AND jsonb_typeof(v_u->'value') = 'array' THEN
                    SELECT coalesce(array_agg(a_skd_filter_scalar(x)), ARRAY[]::text[]) INTO v_ulist
                      FROM jsonb_array_elements(v_u->'value') x;
                    IF NOT (v_flist && v_ulist) THEN
                        RETURN format('Cannot apply fixed settings. Disjoint list filters on %s.', v_f->>'field');
                    END IF;
                ELSIF v_uop IN ('not_in', 'not_in_list_by_hierarchy') AND jsonb_typeof(v_u->'value') = 'array' THEN
                    SELECT coalesce(array_agg(a_skd_filter_scalar(x)), ARRAY[]::text[]) INTO v_ulist
                      FROM jsonb_array_elements(v_u->'value') x;
                    IF cardinality(v_flist) > 0 AND v_flist <@ v_ulist THEN
                        RETURN format('Cannot apply fixed settings. User not_in excludes entire fixed list on %s.', v_f->>'field');
                    END IF;
                END IF;
            ELSIF v_fop IN ('not_in', 'not_in_list_by_hierarchy') AND jsonb_typeof(v_f->'value') = 'array' THEN
                SELECT coalesce(array_agg(a_skd_filter_scalar(x)), ARRAY[]::text[]) INTO v_flist
                  FROM jsonb_array_elements(v_f->'value') x;
                IF v_uop = 'eq' AND a_skd_filter_scalar(v_u->'value') = ANY(v_flist) THEN
                    RETURN format('Cannot apply fixed settings. Filter value forbidden by fixed not_in on %s.', v_f->>'field');
                END IF;
            END IF;
        END LOOP;
    END LOOP;
    RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION a_skd_check_fixed_filter_conflict(jsonb, jsonb) FROM PUBLIC, r1_runtime;

-- Remap a single filter item (including recursive groups) to target report field names.
-- Sets out_error if any active filter field cannot be mapped!
CREATE OR REPLACE FUNCTION a_skd_remap_filters(
    in_filters jsonb,
    in_mappings jsonb,
    in_target_public_fields jsonb,
    OUT out_filters jsonb,
    OUT out_error text
)
LANGUAGE plpgsql IMMUTABLE AS
$$
DECLARE
    v_flt jsonb;
    v_sub_filters jsonb;
    v_sub_err text;
    v_src_field text;
    v_tgt_field text;
    v_map jsonb;
    v_pub jsonb;
BEGIN
    out_filters := '[]'::jsonb;
    out_error := NULL;
    IF in_filters IS NULL OR jsonb_typeof(in_filters) <> 'array' THEN
        RETURN;
    END IF;
    FOR v_flt IN SELECT value FROM jsonb_array_elements(in_filters)
    LOOP
        IF coalesce((v_flt->>'use')::boolean, true) = false THEN
            CONTINUE;
        END IF;
        IF v_flt->>'kind' = 'group' THEN
            SELECT r.out_filters, r.out_error
              INTO v_sub_filters, v_sub_err
              FROM a_skd_remap_filters(v_flt->'items', in_mappings, in_target_public_fields) r;
            IF v_sub_err IS NOT NULL THEN
                out_error := v_sub_err;
                RETURN;
            END IF;
            out_filters := out_filters || jsonb_build_array(
                jsonb_build_object('kind', 'group', 'logic', v_flt->>'logic', 'items', v_sub_filters)
                || CASE WHEN v_flt ? 'periodGrain' THEN jsonb_build_object('periodGrain',v_flt->'periodGrain') ELSE '{}' END
            );
            CONTINUE;
        END IF;
        v_src_field := v_flt->>'field';
        v_tgt_field := NULL;
        IF in_mappings IS NOT NULL AND jsonb_typeof(in_mappings) = 'array' THEN
            SELECT m->>'targetField' INTO v_tgt_field
              FROM jsonb_array_elements(in_mappings) m
             WHERE lower(coalesce(m->>'sourceField', '')) = lower(v_src_field)
               AND NOT coalesce((m->>'isParameter')::boolean, false)
             LIMIT 1;
        END IF;
        IF v_tgt_field IS NULL THEN
            out_error := format('Cannot map active filter field %s to target report.', v_src_field);
            RETURN;
        END IF;
        SELECT pf INTO v_pub
          FROM jsonb_array_elements(in_target_public_fields) pf
         WHERE pf->>'dataPath' = v_tgt_field OR pf->>'field' = v_tgt_field OR pf->>'path' = v_tgt_field
         LIMIT 1;
        IF v_pub IS NULL THEN
            out_error := format('Mapped drill-down target field %s is not public or does not exist.', v_tgt_field);
            RETURN;
        END IF;
        out_filters := out_filters || jsonb_build_array(
            v_flt || jsonb_build_object('field', v_tgt_field)
        );
    END LOOP;
END;
$$;
REVOKE ALL ON FUNCTION a_skd_remap_filters(jsonb, jsonb, jsonb) FROM PUBLIC, r1_runtime;

CREATE OR REPLACE FUNCTION a_skd_strip_hidden_filters(in_filters jsonb, in_hidden text[])
RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE AS
$$
DECLARE
    v_out jsonb := '[]'::jsonb;
    v_item jsonb;
    v_sub jsonb;
BEGIN
    IF in_filters IS NULL OR jsonb_typeof(in_filters) <> 'array' THEN
        RETURN '[]'::jsonb;
    END IF;
    FOR v_item IN SELECT value FROM jsonb_array_elements(in_filters)
    LOOP
        IF jsonb_typeof(v_item) <> 'object' THEN CONTINUE; END IF;
        IF v_item->>'kind' = 'group' THEN
            v_sub := a_skd_strip_hidden_filters(v_item->'items', in_hidden);
            IF jsonb_array_length(v_sub) > 0 THEN
                v_out := v_out || jsonb_build_array(jsonb_set(v_item, '{items}', v_sub));
            END IF;
        ELSE
            IF v_item->>'field' IS NOT NULL AND v_item->>'field' = ANY(coalesce(in_hidden, ARRAY[]::text[])) THEN
                CONTINUE;
            END IF;
            v_out := v_out || jsonb_build_array(v_item);
        END IF;
    END LOOP;
    RETURN v_out;
END;
$$;
REVOKE ALL ON FUNCTION a_skd_strip_hidden_filters(jsonb, text[]) FROM PUBLIC, r1_runtime;

CREATE OR REPLACE FUNCTION a_skd_build_field_kind_map(in_public_fields jsonb)
RETURNS jsonb
LANGUAGE sql IMMUTABLE AS
$$
    SELECT coalesce(jsonb_object_agg(
        coalesce(pf->>'dataPath', pf->>'path', pf->>'field'),
        coalesce(pf->>'scalarKind', pf->>'kind', 'string')
    ), '{}'::jsonb)
    FROM jsonb_array_elements(coalesce(in_public_fields, '[]'::jsonb)) pf
    WHERE coalesce(pf->>'dataPath', pf->>'path', pf->>'field', '') <> '';
$$;
REVOKE ALL ON FUNCTION a_skd_build_field_kind_map(jsonb) FROM PUBLIC, r1_runtime;

CREATE OR REPLACE FUNCTION a_skd_json_to_typed_kind(in_val jsonb, in_kind text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE AS
$$
DECLARE
    v_txt text;
BEGIN
    IF in_val IS NULL OR jsonb_typeof(in_val) = 'null' THEN
        RETURN a_skd_typed_null();
    END IF;
    IF jsonb_typeof(in_val) = 'object' AND in_val ? 'kind' THEN
        IF in_kind = 'date' AND in_val->>'kind' IN ('string', 'timestamp', 'date') AND in_val->>'raw' IS NOT NULL THEN
            RETURN jsonb_build_object('kind', 'date', 'raw', substr(in_val->>'raw', 1, 10));
        END IF;
        RETURN in_val;
    END IF;
    IF jsonb_typeof(in_val) = 'number' THEN
        RETURN a_skd_numeric_to_typed((in_val #>> '{}')::numeric);
    END IF;
    IF jsonb_typeof(in_val) = 'boolean' THEN
        RETURN jsonb_build_object('kind', 'boolean', 'raw', in_val);
    END IF;
    IF in_kind = 'standard_period' THEN
        RETURN jsonb_build_object(
            'kind', 'standard_period',
            'raw', CASE WHEN jsonb_typeof(in_val) = 'object' THEN in_val::text ELSE in_val #>> '{}' END
        );
    END IF;
    v_txt := in_val #>> '{}';
    IF in_kind = 'date' THEN
        RETURN jsonb_build_object('kind', 'date', 'raw', substr(v_txt, 1, 10));
    ELSIF in_kind = 'timestamp' THEN
        RETURN jsonb_build_object('kind', 'timestamp', 'raw', v_txt);
    ELSIF in_kind = 'integer' AND pg_input_is_valid(v_txt, 'bigint') THEN
        RETURN jsonb_build_object('kind', 'integer', 'raw', v_txt::bigint);
    ELSIF in_kind = 'decimal' AND pg_input_is_valid(v_txt, 'numeric') THEN
        RETURN a_skd_numeric_to_typed(v_txt::numeric);
    ELSIF in_kind = 'ref' THEN
        RETURN jsonb_build_object('kind', 'ref', 'raw', v_txt);
    END IF;
    RETURN jsonb_build_object('kind', 'string', 'raw', v_txt);
END;
$$;
REVOKE ALL ON FUNCTION a_skd_json_to_typed_kind(jsonb, text) FROM PUBLIC, r1_runtime;

CREATE OR REPLACE FUNCTION a_skd_json_to_typed(in_val jsonb)
RETURNS jsonb
LANGUAGE sql IMMUTABLE AS
$$ SELECT a_skd_json_to_typed_kind(in_val, NULL); $$;
REVOKE ALL ON FUNCTION a_skd_json_to_typed(jsonb) FROM PUBLIC, r1_runtime;

CREATE OR REPLACE FUNCTION a_skd_strip_hidden_values(in_row jsonb, in_hidden text[], in_kind_map jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE AS
$$
DECLARE
    v_k text;
    v_out jsonb := '{}'::jsonb;
BEGIN
    IF in_row IS NULL OR jsonb_typeof(in_row) <> 'object' THEN
        RETURN '{}'::jsonb;
    END IF;
    FOR v_k IN SELECT jsonb_object_keys(in_row)
    LOOP
        IF in_hidden IS NULL OR NOT (v_k = ANY(in_hidden)) THEN
            v_out := v_out || jsonb_build_object(
                v_k,
                a_skd_json_to_typed_kind(in_row->v_k, in_kind_map->>v_k)
            );
        END IF;
    END LOOP;
    RETURN v_out;
END;
$$;
REVOKE ALL ON FUNCTION a_skd_strip_hidden_values(jsonb, text[], jsonb) FROM PUBLIC, r1_runtime;

CREATE OR REPLACE FUNCTION a_skd_typed_key_obj(in_raw_obj jsonb, in_kind_map jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE AS
$$
DECLARE
    v_k text;
    v_out jsonb := '{}'::jsonb;
BEGIN
    IF in_raw_obj IS NULL OR jsonb_typeof(in_raw_obj) <> 'object' THEN
        RETURN '{}'::jsonb;
    END IF;
    FOR v_k IN SELECT jsonb_object_keys(in_raw_obj)
    LOOP
        v_out := v_out || jsonb_build_object(
            v_k,
            a_skd_json_to_typed_kind(in_raw_obj->v_k, in_kind_map->>v_k)
        );
    END LOOP;
    RETURN v_out;
END;
$$;
REVOKE ALL ON FUNCTION a_skd_typed_key_obj(jsonb, jsonb) FROM PUBLIC, r1_runtime;

CREATE OR REPLACE FUNCTION a_skd_resolve_variant_name(in_report a_skd_report_map, in_requested text)
RETURNS text
LANGUAGE plpgsql IMMUTABLE AS
$$
DECLARE
    v_req text := nullif(btrim(coalesce(in_requested, '')), '');
    v_first text;
BEGIN
    IF v_req IS NOT NULL THEN
        IF EXISTS (
            SELECT 1 FROM jsonb_array_elements(coalesce(in_report.variants, '[]'::jsonb)) elem
             WHERE elem->>'name' = v_req
        ) THEN
            RETURN v_req;
        END IF;
        RETURN v_req;
    END IF;
    IF jsonb_array_length(coalesce(in_report.variants, '[]'::jsonb)) > 0 THEN
        v_first := in_report.variants->0->>'name';
        IF coalesce(v_first, '') <> '' THEN
            RETURN v_first;
        END IF;
    END IF;
    RETURN 'Default';
END;
$$;
REVOKE ALL ON FUNCTION a_skd_resolve_variant_name(a_skd_report_map, text) FROM PUBLIC, r1_runtime;

CREATE OR REPLACE FUNCTION a_skd_get_base_variant(in_report a_skd_report_map, in_variant_name text)
RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE AS
$$
DECLARE
    v_var jsonb;
BEGIN
    SELECT elem INTO v_var
      FROM jsonb_array_elements(coalesce(in_report.variants, '[]'::jsonb)) elem
     WHERE elem->>'name' = in_variant_name
     LIMIT 1;
    IF v_var IS NULL AND jsonb_array_length(coalesce(in_report.variants, '[]'::jsonb)) > 0 THEN
        v_var := in_report.variants->0;
    END IF;
    IF v_var IS NULL THEN
        v_var := coalesce(in_report.default_settings, '{}'::jsonb);
    END IF;
    RETURN v_var;
END;
$$;
REVOKE ALL ON FUNCTION a_skd_get_base_variant(a_skd_report_map, text) FROM PUBLIC, r1_runtime;

-- Preserve SQL NULL as a present key. Project from the original object so a
-- renamed column can never read a sibling's already translated value.
CREATE OR REPLACE FUNCTION a_skd_project_row(in_row jsonb, fields jsonb) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE
    f jsonb;
    original text;
    projected jsonb := in_row;
BEGIN
    FOR f IN SELECT value FROM jsonb_array_elements(fields) WHERE value->>'field' <> value->>'dataPath'
    LOOP
        original := f->>'field';
        -- The query rewriter can remove an unused optional join. Only
        -- selected columns and expression dependencies must still be present.
        IF NOT in_row ? original THEN CONTINUE; END IF;
        projected := (projected - original) || jsonb_build_object(f->>'dataPath', in_row->original);
    END LOOP;
    RETURN projected;
END $$;
REVOKE ALL ON FUNCTION a_skd_project_row(jsonb,jsonb) FROM PUBLIC, r1_runtime;

-- Both the register source and the calendar must use the same typed key.
CREATE OR REPLACE FUNCTION a_skd_movement_key(vals jsonb, key_fields text[], kinds jsonb)
RETURNS text LANGUAGE sql IMMUTABLE AS $$
    SELECT jsonb_agg(a_skd_filter_scalar(CASE WHEN jsonb_typeof(vals->f)='object' THEN vals->f
            ELSE a_skd_json_to_typed_kind(vals->f,kinds->>f) END) ORDER BY ord)::text
      FROM unnest(key_fields) WITH ORDINALITY AS keys(f,ord);
$$;
REVOKE ALL ON FUNCTION a_skd_movement_key(jsonb,text[],jsonb) FROM PUBLIC, r1_runtime;

CREATE OR REPLACE FUNCTION a_skd_resource_ast(resource jsonb, chain text[], overall boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE matched jsonb;
BEGIN
    IF NOT resource ? 'formulas' THEN RETURN resource->'ast'; END IF;
    SELECT f->'ast' INTO matched
      FROM jsonb_array_elements(resource->'formulas') f
      LEFT JOIN LATERAL generate_subscripts(chain, 1) level_no ON NOT overall AND f->>'scopeKind' = 'field_path'
        AND lower(f->>'scope') IN (lower(chain[level_no]), lower(array_to_string(chain[1:level_no], '.')))
     WHERE level_no IS NOT NULL OR f->>'scopeKind' = 'universal' OR (overall AND f->>'scopeKind' = 'overall')
     ORDER BY level_no DESC NULLS LAST, (f->>'scopeKind' = 'overall') DESC, length(f->>'scope') DESC LIMIT 1;
    RETURN matched;
END $$;
REVOKE ALL ON FUNCTION a_skd_resource_ast(jsonb,text[],boolean) FROM PUBLIC, r1_runtime;

-- SKB-12: Resolve sys_standard_period preset or custom interval to exact bounds.
CREATE OR REPLACE FUNCTION a_skd_resolve_standard_period(
    in_val jsonb,
    in_ref_date date DEFAULT current_date
) RETURNS jsonb
LANGUAGE plpgsql STABLE AS
$$
DECLARE
    v_obj jsonb;
    v_raw_var text;
    v_var text;
    v_start date;
    v_end date;
    v_ref date := coalesce(in_ref_date, current_date);
    v_txt text;
    v_s_txt text;
    v_e_txt text;
BEGIN
    IF in_val IS NULL OR jsonb_typeof(in_val) = 'null' THEN
        RETURN NULL;
    END IF;
    IF jsonb_typeof(in_val) = 'object' THEN
        IF in_val ? 'kind' AND in_val ? 'raw' THEN
            IF in_val->>'kind' = 'null' OR jsonb_typeof(in_val->'raw') = 'null' THEN RETURN NULL; END IF;
            RETURN a_skd_resolve_standard_period(in_val->'raw', v_ref);
        END IF;
        v_obj := in_val;
        v_raw_var := coalesce(in_val->>'variant', in_val->>'variant$', 'custom');
    ELSIF jsonb_typeof(in_val) = 'string' THEN
        v_txt := btrim(in_val #>> '{}');
        IF v_txt = '' THEN RETURN NULL; END IF;
        IF left(v_txt, 1) = '{' THEN
            BEGIN
                v_obj := v_txt::jsonb;
            EXCEPTION WHEN others THEN
                RAISE SQLSTATE 'P2001' USING MESSAGE = 'Invalid standard_period JSON object.';
            END;
            v_raw_var := coalesce(v_obj->>'variant', v_obj->>'variant$', 'custom');
        ELSE
            v_obj := '{}'::jsonb;
            v_raw_var := v_txt;
        END IF;
    ELSE
        RAISE SQLSTATE 'P2001' USING MESSAGE = 'Invalid standard_period value.';
    END IF;

    v_var := regexp_replace(lower(btrim(coalesce(v_raw_var, 'custom'))), '[\s$-]+', '', 'g');
    v_var := CASE v_var
        WHEN 'custom' THEN 'custom'
        WHEN 'customperiod' THEN 'custom'
        WHEN 'произвольныйпериод' THEN 'custom'
        WHEN 'today' THEN 'today'
        WHEN 'сегодня' THEN 'today'
        WHEN 'yesterday' THEN 'yesterday'
        WHEN 'вчера' THEN 'yesterday'
        WHEN 'thisweek' THEN 'this_week'
        WHEN 'this_week' THEN 'this_week'
        WHEN 'этанеделя' THEN 'this_week'
        WHEN 'lastweek' THEN 'last_week'
        WHEN 'last_week' THEN 'last_week'
        WHEN 'прошлаянеделя' THEN 'last_week'
        WHEN 'thismonth' THEN 'this_month'
        WHEN 'this_month' THEN 'this_month'
        WHEN 'этотмесяц' THEN 'this_month'
        WHEN 'lastmonth' THEN 'last_month'
        WHEN 'last_month' THEN 'last_month'
        WHEN 'прошлыймесяц' THEN 'last_month'
        WHEN 'thisquarter' THEN 'this_quarter'
        WHEN 'this_quarter' THEN 'this_quarter'
        WHEN 'этотквартал' THEN 'this_quarter'
        WHEN 'lastquarter' THEN 'last_quarter'
        WHEN 'last_quarter' THEN 'last_quarter'
        WHEN 'прошлыйквартал' THEN 'last_quarter'
        WHEN 'thisyear' THEN 'this_year'
        WHEN 'this_year' THEN 'this_year'
        WHEN 'этотгод' THEN 'this_year'
        WHEN 'lastyear' THEN 'last_year'
        WHEN 'last_year' THEN 'last_year'
        WHEN 'прошлыйгод' THEN 'last_year'
        WHEN 'frombeginningofmonth' THEN 'from_beginning_of_month'
        WHEN 'from_beginning_of_month' THEN 'from_beginning_of_month'
        WHEN 'frombeginningofthismonth' THEN 'from_beginning_of_month'
        WHEN 'сначалаэтогомесяца' THEN 'from_beginning_of_month'
        WHEN 'frombeginningofquarter' THEN 'from_beginning_of_quarter'
        WHEN 'from_beginning_of_quarter' THEN 'from_beginning_of_quarter'
        WHEN 'frombeginningofthisquarter' THEN 'from_beginning_of_quarter'
        WHEN 'сначалаэтогоквартала' THEN 'from_beginning_of_quarter'
        WHEN 'frombeginningofyear' THEN 'from_beginning_of_year'
        WHEN 'from_beginning_of_year' THEN 'from_beginning_of_year'
        WHEN 'frombeginningofthisyear' THEN 'from_beginning_of_year'
        WHEN 'сначалаэтогогода' THEN 'from_beginning_of_year'
        ELSE NULL
    END;

    IF v_var IS NULL THEN
        RAISE SQLSTATE 'P2001' USING MESSAGE = format('Unknown standard period variant: %s', v_raw_var);
    END IF;

    IF v_var = 'custom' THEN
        v_s_txt := nullif(btrim(coalesce(v_obj->>'startDate', v_obj->>'start_date', v_obj->>'start_date$', '')), '');
        v_e_txt := nullif(btrim(coalesce(v_obj->>'endDate', v_obj->>'end_date', v_obj->>'end_date$', '')), '');
        IF v_s_txt IS NOT NULL THEN
            IF left(v_s_txt, 10) !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' OR NOT pg_input_is_valid(left(v_s_txt, 10), 'date') THEN
                RAISE SQLSTATE 'P2001' USING MESSAGE = format('Invalid standard_period startDate: %s', v_s_txt);
            END IF;
            v_start := left(v_s_txt, 10)::date;
        END IF;
        IF v_e_txt IS NOT NULL THEN
            IF left(v_e_txt, 10) !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' OR NOT pg_input_is_valid(left(v_e_txt, 10), 'date') THEN
                RAISE SQLSTATE 'P2001' USING MESSAGE = format('Invalid standard_period endDate: %s', v_e_txt);
            END IF;
            v_end := left(v_e_txt, 10)::date;
        END IF;
    ELSIF v_var = 'today' THEN
        v_start := v_ref; v_end := v_ref;
    ELSIF v_var = 'yesterday' THEN
        v_start := v_ref - 1; v_end := v_ref - 1;
    ELSIF v_var = 'this_week' THEN
        v_start := date_trunc('week', v_ref::timestamp)::date;
        v_end := v_start + 6;
    ELSIF v_var = 'last_week' THEN
        v_start := date_trunc('week', v_ref::timestamp)::date - 7;
        v_end := v_start + 6;
    ELSIF v_var = 'this_month' THEN
        v_start := date_trunc('month', v_ref::timestamp)::date;
        v_end := (date_trunc('month', v_ref::timestamp) + interval '1 month - 1 day')::date;
    ELSIF v_var = 'last_month' THEN
        v_start := (date_trunc('month', v_ref::timestamp) - interval '1 month')::date;
        v_end := (date_trunc('month', v_ref::timestamp) - interval '1 day')::date;
    ELSIF v_var = 'this_quarter' THEN
        v_start := date_trunc('quarter', v_ref::timestamp)::date;
        v_end := (date_trunc('quarter', v_ref::timestamp) + interval '3 months - 1 day')::date;
    ELSIF v_var = 'last_quarter' THEN
        v_start := (date_trunc('quarter', v_ref::timestamp) - interval '3 months')::date;
        v_end := (date_trunc('quarter', v_ref::timestamp) - interval '1 day')::date;
    ELSIF v_var = 'this_year' THEN
        v_start := date_trunc('year', v_ref::timestamp)::date;
        v_end := (date_trunc('year', v_ref::timestamp) + interval '1 year - 1 day')::date;
    ELSIF v_var = 'last_year' THEN
        v_start := (date_trunc('year', v_ref::timestamp) - interval '1 year')::date;
        v_end := (date_trunc('year', v_ref::timestamp) - interval '1 day')::date;
    ELSIF v_var = 'from_beginning_of_month' THEN
        v_start := date_trunc('month', v_ref::timestamp)::date;
        v_end := v_ref;
    ELSIF v_var = 'from_beginning_of_quarter' THEN
        v_start := date_trunc('quarter', v_ref::timestamp)::date;
        v_end := v_ref;
    ELSIF v_var = 'from_beginning_of_year' THEN
        v_start := date_trunc('year', v_ref::timestamp)::date;
        v_end := v_ref;
    END IF;

    RETURN jsonb_build_object(
        'variant', v_var,
        'startDate', CASE WHEN v_start IS NOT NULL THEN to_char(v_start, 'YYYY-MM-DD') ELSE NULL END,
        'endDate', CASE WHEN v_end IS NOT NULL THEN to_char(v_end, 'YYYY-MM-DD') ELSE NULL END,
        'startTimestamp', CASE WHEN v_start IS NOT NULL THEN to_char(v_start, 'YYYY-MM-DD') || 'T00:00:00' ELSE NULL END,
        'endTimestamp', CASE WHEN v_end IS NOT NULL THEN to_char(v_end, 'YYYY-MM-DD') || 'T23:59:59.999' ELSE NULL END
    );
END;
$$;
REVOKE ALL ON FUNCTION a_skd_resolve_standard_period(jsonb, date) FROM PUBLIC, r1_runtime;

-- SKB-12: Evaluate safe parameter.expression (&Period.StartDate, &Период.ДатаОкончания, BeginOfPeriod/EndOfPeriod, &OtherParam).
CREATE OR REPLACE FUNCTION a_skd_eval_param_expression(
    in_expr text,
    in_params jsonb,
    in_target_kind text,
    in_ref_date date DEFAULT current_date
) RETURNS jsonb
LANGUAGE plpgsql STABLE AS
$$
DECLARE
    v_expr text := btrim(coalesce(in_expr, ''));
    v_m text[];
    v_pname text;
    v_prop text;
    v_resolved jsonb;
    v_d_str text;
    v_fn text;
    v_arg_val jsonb;
    v_grain text;
    v_base_d date;
    v_aligned date;
    v_is_end boolean;
BEGIN
    IF v_expr = '' THEN RETURN 'null'::jsonb; END IF;

    -- 1. &Param.StartDate / &Param.EndDate / &Период.ДатаНачала / &Период.ДатаОкончания
    v_m := regexp_match(v_expr, '^&([^\s.()]+)\.([^\s.()]+)$');
    IF v_m IS NOT NULL THEN
        v_pname := v_m[1];
        v_prop := regexp_replace(lower(v_m[2]), '[_$]', '', 'g');
        IF NOT (in_params ? v_pname) OR in_params->v_pname = 'null'::jsonb THEN
            RETURN 'null'::jsonb;
        END IF;
        v_resolved := a_skd_resolve_standard_period(in_params->v_pname, in_ref_date);
        IF v_resolved IS NULL THEN RETURN 'null'::jsonb; END IF;
        IF v_prop IN ('startdate', 'датаначала') THEN
            v_d_str := CASE WHEN in_target_kind = 'timestamp' THEN v_resolved->>'startTimestamp' ELSE v_resolved->>'startDate' END;
            RETURN CASE WHEN v_d_str IS NULL THEN 'null'::jsonb ELSE to_jsonb(v_d_str) END;
        ELSIF v_prop IN ('enddate', 'датаокончания') THEN
            v_d_str := CASE WHEN in_target_kind = 'timestamp' THEN v_resolved->>'endTimestamp' ELSE v_resolved->>'endDate' END;
            RETURN CASE WHEN v_d_str IS NULL THEN 'null'::jsonb ELSE to_jsonb(v_d_str) END;
        END IF;
        RETURN 'null'::jsonb;
    END IF;

    -- 2. BeginOfPeriod(&P, 'Month') / EndOfPeriod(&P, 'Month') / НачалоПериода / КонецПериода
    v_m := regexp_match(v_expr, '^(BeginOfPeriod|EndOfPeriod|НачалоПериода|КонецПериода)\s*\(\s*([^,]+?)\s*,\s*["'']([^"'']+)["'']\s*\)$', 'i');
    IF v_m IS NOT NULL THEN
        v_fn := lower(v_m[1]);
        v_is_end := v_fn IN ('endofperiod', 'конецпериода');
        v_arg_val := a_skd_eval_param_expression(v_m[2], in_params, 'date', in_ref_date);
        IF v_arg_val IS NULL OR v_arg_val = 'null'::jsonb THEN RETURN 'null'::jsonb; END IF;
        v_d_str := left(v_arg_val #>> '{}', 10);
        IF v_d_str !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' OR NOT pg_input_is_valid(v_d_str, 'date') THEN
            RETURN 'null'::jsonb;
        END IF;
        v_base_d := v_d_str::date;
        v_grain := lower(btrim(v_m[3]));
        IF v_grain IN ('day', 'день') THEN
            v_aligned := v_base_d;
        ELSIF v_grain IN ('week', 'неделя') THEN
            v_aligned := date_trunc('week', v_base_d::timestamp)::date + CASE WHEN v_is_end THEN 6 ELSE 0 END;
        ELSIF v_grain IN ('month', 'месяц') THEN
            v_aligned := CASE WHEN v_is_end THEN (date_trunc('month', v_base_d::timestamp) + interval '1 month - 1 day')::date ELSE date_trunc('month', v_base_d::timestamp)::date END;
        ELSIF v_grain IN ('quarter', 'квартал') THEN
            v_aligned := CASE WHEN v_is_end THEN (date_trunc('quarter', v_base_d::timestamp) + interval '3 months - 1 day')::date ELSE date_trunc('quarter', v_base_d::timestamp)::date END;
        ELSIF v_grain IN ('year', 'год') THEN
            v_aligned := CASE WHEN v_is_end THEN (date_trunc('year', v_base_d::timestamp) + interval '1 year - 1 day')::date ELSE date_trunc('year', v_base_d::timestamp)::date END;
        ELSE
            v_aligned := v_base_d;
        END IF;
        v_d_str := to_char(v_aligned, 'YYYY-MM-DD');
        IF in_target_kind = 'timestamp' THEN
            v_d_str := v_d_str || CASE WHEN v_is_end THEN 'T23:59:59.999' ELSE 'T00:00:00' END;
        END IF;
        RETURN to_jsonb(v_d_str);
    END IF;

    -- 3. Direct reference &OtherParam
    v_m := regexp_match(v_expr, '^&([^\s.()]+)$');
    IF v_m IS NOT NULL THEN
        RETURN coalesce(in_params->(v_m[1]), 'null'::jsonb);
    END IF;

    RETURN 'null'::jsonb;
END;
$$;
REVOKE ALL ON FUNCTION a_skd_eval_param_expression(text, jsonb, text, date) FROM PUBLIC, r1_runtime;

CREATE OR REPLACE FUNCTION a_skd_parameter_value(def jsonb, val jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE AS $$
DECLARE
    kind text := def->>'scalarKind';
    label text := coalesce(nullif(def->>'title',''),def->>'name');
    raw jsonb := val;
    txt text;
    v_resolved_period jsonb;
    v_allowed boolean;
BEGIN
    IF val IS NULL OR val='null' THEN RETURN 'null'; END IF;
    IF kind = 'standard_period' THEN
        IF jsonb_typeof(val)='object' AND val ? 'kind' THEN
            IF val->>'kind'='null' AND val->'raw'='null' THEN RETURN 'null'; END IF;
            IF val->>'kind' IS DISTINCT FROM 'standard_period' THEN
                RAISE SQLSTATE 'P2001' USING MESSAGE=format('Invalid type for %s. Expected standard_period.',label);
            END IF;
            raw := val->'raw';
        END IF;
        IF raw='null' THEN RETURN 'null'; END IF;
        v_resolved_period := a_skd_resolve_standard_period(raw);
        RETURN coalesce(v_resolved_period, 'null'::jsonb);
    END IF;
    IF jsonb_typeof(val)='object' THEN
        IF val->>'kind'='null' AND val->'raw'='null' THEN RETURN 'null'; END IF;
        IF NOT val ? 'raw' OR val->>'kind' IS DISTINCT FROM kind THEN
            RAISE SQLSTATE 'P2001' USING MESSAGE=format('Invalid type for %s. Expected %s.',label,kind);
        END IF;
        raw := val->'raw';
    END IF;
    IF raw='null' THEN RETURN 'null'; END IF;
    IF (def->>'isArray')::boolean AND jsonb_typeof(raw)='array' THEN
        RETURN (SELECT coalesce(jsonb_agg(a_skd_parameter_value(def-'isArray',x)),'[]')
                  FROM jsonb_array_elements(raw) x);
    END IF;
    txt := raw #>> '{}';
    IF kind IN ('date','timestamp') AND txt='' THEN RETURN 'null'; END IF;
    IF coalesce((def->>'isArray')::boolean,false) OR jsonb_typeof(raw) IN ('array','object')
       OR (kind='date' AND (txt !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' OR NOT pg_input_is_valid(txt,'date')))
       OR (kind='timestamp' AND (txt !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}([T ]([01][0-9]|2[0-3]):[0-5][0-9](:[0-5][0-9]([.][0-9]{1,6})?)?)?$'
                                 OR NOT pg_input_is_valid(txt,'timestamp')))
       OR (kind='integer' AND NOT pg_input_is_valid(txt,'bigint'))
       OR (kind='decimal' AND (txt !~ '^[+-]?([0-9]+([.][0-9]*)?|[.][0-9]+)$' OR NOT pg_input_is_valid(txt,'numeric')))
       OR (kind='boolean' AND txt NOT IN ('true','false'))
       OR (kind IN ('string','ref') AND jsonb_typeof(raw)<>'string') THEN
        RAISE SQLSTATE 'P2001' USING MESSAGE=format('Enter a valid %s value for %s.',kind,label);
    END IF;
    -- SKB-12: Enforce availableValues membership when restricted choice list is declared on the parameter!
    IF jsonb_typeof(def->'availableValues') = 'array' AND jsonb_array_length(def->'availableValues') > 0 THEN
        SELECT EXISTS (
            SELECT 1 FROM jsonb_array_elements(def->'availableValues') av
             WHERE a_skd_filter_scalar(coalesce(av->'value', av)) IS NOT DISTINCT FROM txt
        ) INTO v_allowed;
        IF NOT v_allowed THEN
            RAISE SQLSTATE 'P2001' USING MESSAGE=format('Value %s for %s is not in the list of available values.', txt, label);
        END IF;
    END IF;
    RETURN raw;
END $$;
REVOKE ALL ON FUNCTION a_skd_parameter_value(jsonb,jsonb) FROM PUBLIC, r1_runtime;

-- Resolve each layer while its type information is still available.
-- Only a missing key inherits a value. An explicit null clears it.
-- SKB-12 + SKV-03 + SKV-11#2:
--   Layer 1: schema defaults
--   Layer 2: variant/user settings (blocked for useRestriction=true)
--   Layer 3: explicit parameters (blocked for useRestriction=true)
--   Layer 4: fixed_settings.parameters || runtime_fixed (ALWAYS authoritative, above useRestriction & parameter.expression!)
--   Expressions: skip fixed params AND skip unrestricted params explicitly supplied by the user!
DROP FUNCTION IF EXISTS a_skd_parameter_values(a_skd_report_map, jsonb, jsonb) CASCADE;
CREATE OR REPLACE FUNCTION a_skd_parameter_values(
    report a_skd_report_map,
    settings jsonb,
    explicit_values jsonb,
    runtime_fixed jsonb DEFAULT '{}'::jsonb
) RETURNS jsonb LANGUAGE plpgsql STABLE AS $$
DECLARE
    params jsonb := '{}';
    layers jsonb[];
    layer jsonb;
    layer_idx integer;
    def jsonb;
    k text;
    v jsonb;
    v_val jsonb;
    v_fixed_names text[] := ARRAY[]::text[];
    v_user_supplied_names text[] := ARRAY[]::text[];
    v_pass integer;
    v_expr text;
BEGIN
    layers := ARRAY[
        (SELECT coalesce(jsonb_object_agg(p->>'name',p->'defaultValue'), '{}')
           FROM jsonb_array_elements(report.parameters) p WHERE p ? 'defaultValue'),
        coalesce(settings->'parameters','{}'),
        coalesce(explicit_values,'{}'),
        (SELECT coalesce(jsonb_object_agg(f->>'name',f->'value'), '{}')
           FROM jsonb_array_elements(coalesce(report.fixed_settings->'parameters','[]')) f)
            || coalesce(runtime_fixed, '{}'::jsonb)
    ];
    FOR layer_idx IN 1 .. 4 LOOP
        layer := layers[layer_idx];
        IF jsonb_typeof(layer) IS DISTINCT FROM 'object' THEN
            RAISE SQLSTATE 'P2001' USING MESSAGE='Expected an object of report parameters.';
        END IF;
        FOR k,v IN SELECT * FROM jsonb_each(layer) LOOP
            SELECT p INTO def FROM jsonb_array_elements(report.parameters) p WHERE p->>'name'=k;
            IF def IS NULL THEN
                RAISE SQLSTATE 'P2001' USING MESSAGE=format('Unknown report parameter %s.',k);
            END IF;
            -- SKB-12: Parameters with useRestriction=true cannot be overridden by user settings/explicit input!
            -- SKV-03: Layer 4 (report fixed + runtime fixedParameters) ALWAYS applies, even when useRestriction=true!
            IF layer_idx IN (2, 3) AND coalesce((def->>'useRestriction')::boolean, false) THEN
                CONTINUE;
            END IF;
            v_val := a_skd_parameter_value(def, v);
            IF layer_idx = 4 THEN
                v_fixed_names := array_append(v_fixed_names, k);
            ELSIF layer_idx IN (2, 3) THEN
                IF v_val IS NOT NULL AND v_val <> 'null'::jsonb THEN
                    v_user_supplied_names := array_append(v_user_supplied_names, k);
                ELSE
                    v_user_supplied_names := array_remove(v_user_supplied_names, k);
                END IF;
            END IF;
            params := params || jsonb_build_object(k, v_val);
        END LOOP;
    END LOOP;

    -- SKB-12 + SKV-11#2: Evaluate parameter.expression in multi-pass order (2 passes for chained expressions)
    FOR v_pass IN 1 .. 2 LOOP
        FOR def IN SELECT value FROM jsonb_array_elements(coalesce(report.parameters, '[]'::jsonb)) LOOP
            v_expr := nullif(btrim(coalesce(def->>'expression', '')), '');
            IF v_expr IS NULL THEN CONTINUE; END IF;
            k := def->>'name';
            IF k = ANY(v_fixed_names) THEN CONTINUE; END IF;
            -- SKV-11#2: When useRestriction=false, preserve explicit user-supplied value instead of overwriting it!
            IF NOT coalesce((def->>'useRestriction')::boolean, false) AND (k = ANY(v_user_supplied_names)) THEN
                CONTINUE;
            END IF;
            params := params || jsonb_build_object(
                k,
                a_skd_eval_param_expression(v_expr, params, coalesce(def->>'scalarKind', 'string'))
            );
        END LOOP;
    END LOOP;

    RETURN params;
END $$;
REVOKE ALL ON FUNCTION a_skd_parameter_values(a_skd_report_map,jsonb,jsonb,jsonb) FROM PUBLIC, r1_runtime;

-- Settings can be opened before a required value is filled in. Check
-- completeness and the final period only at the save/execution boundary.
CREATE OR REPLACE FUNCTION a_skd_check_parameters(report a_skd_report_map, variant jsonb, params jsonb)
RETURNS void LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE
    def jsonb;
    period jsonb := variant->'balanceConfig';
    first_key text := period->>'beginParameter';
    last_key text := period->>'endParameter';
BEGIN
    FOR def IN SELECT p FROM jsonb_array_elements(report.parameters) p WHERE (p->>'required')::boolean LOOP
        IF coalesce(params->>(def->>'name'),'')='' OR params->(def->>'name')='[]'::jsonb THEN
            RAISE SQLSTATE 'P2001' USING MESSAGE=format('%s is required. Enter a value in Parameters.',
                coalesce(nullif(def->>'title',''),def->>'name'));
        END IF;
    END LOOP;
    IF period->>'sourceKind'='register_balance_and_turnovers' AND
       (params->>first_key)::timestamp > (params->>last_key)::timestamp THEN
        RAISE SQLSTATE 'P2001' USING MESSAGE=format('Invalid period. %s must not be later than %s.',first_key,last_key);
    END IF;
END $$;
REVOKE ALL ON FUNCTION a_skd_check_parameters(a_skd_report_map,jsonb,jsonb) FROM PUBLIC, r1_runtime;

-- A nonempty timestamp interval can contain no representable register instant.
-- In that case read only the state after the preceding instant.
CREATE OR REPLACE FUNCTION a_skd_between_ticks(variant jsonb, params jsonb)
RETURNS boolean LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE
    spec jsonb := variant->'balanceConfig';
    lo timestamp;
    hi timestamp;
BEGIN
    IF variant->>'queryLanguage'='onec' AND spec->>'sourceKind'='register_balance_and_turnovers' THEN
        lo := (params->>(spec->>'beginParameter'))::timestamp;
        hi := (params->>(spec->>'endParameter'))::timestamp;
        RETURN lo IS NOT NULL AND hi IS NOT NULL AND lo > date_trunc('milliseconds',hi);
    END IF;
    RETURN false;
END $$;
REVOKE ALL ON FUNCTION a_skd_between_ticks(jsonb,jsonb) FROM PUBLIC, r1_runtime;

-- The register domain sys_timestamp stores milliseconds. Casting a microsecond
-- boundary directly rounds to the nearest tick and can include an earlier or
-- later movement. Keep the original values in the profile, result and drill.
CREATE OR REPLACE FUNCTION a_skd_register_query_parameters(variant jsonb, params jsonb)
RETURNS jsonb LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE
    spec jsonb := variant->'balanceConfig';
    first_key text := spec->>'beginParameter';
    last_key text := spec->>'endParameter';
    lo timestamp;
    hi timestamp;
BEGIN
    IF variant->>'queryLanguage' = 'onec' AND spec->>'sourceKind' = 'register_balance_and_turnovers' THEN
        lo := (params->>first_key)::timestamp;
        hi := (params->>last_key)::timestamp;
        IF a_skd_between_ticks(variant,params) THEN
            params := jsonb_set(params,ARRAY[first_key],to_jsonb(date_trunc('milliseconds',hi)));
        ELSIF lo > date_trunc('milliseconds',lo) THEN
            params := jsonb_set(params,ARRAY[first_key],to_jsonb(date_trunc('milliseconds',lo) + interval '1 millisecond'));
        END IF;
        IF hi > date_trunc('milliseconds',hi) THEN
            params := jsonb_set(params,ARRAY[last_key],to_jsonb(date_trunc('milliseconds',hi)));
        END IF;
    END IF;
    RETURN params;
END $$;
REVOKE ALL ON FUNCTION a_skd_register_query_parameters(jsonb,jsonb) FROM PUBLIC, r1_runtime;

CREATE OR REPLACE FUNCTION a_skd_typed_parameters(report a_skd_report_map, params jsonb)
RETURNS jsonb LANGUAGE sql IMMUTABLE AS $$
    SELECT coalesce(jsonb_object_agg(p->>'name',a_skd_json_to_typed_kind(params->(p->>'name'),p->>'scalarKind')), '{}')
    FROM jsonb_array_elements(report.parameters) p WHERE params ? (p->>'name');
$$;
REVOKE ALL ON FUNCTION a_skd_typed_parameters(a_skd_report_map,jsonb) FROM PUBLIC, r1_runtime;

-- SKAZ-02: Extract all referenced field paths from a formula AST node.
CREATE OR REPLACE FUNCTION a_skd_ast_field_paths(in_ast jsonb)
RETURNS text[]
LANGUAGE plpgsql IMMUTABLE AS
$$
DECLARE
    v_kind text;
BEGIN
    IF in_ast IS NULL OR jsonb_typeof(in_ast) <> 'object' THEN
        RETURN ARRAY[]::text[];
    END IF;
    v_kind := in_ast->>'kind';
    IF v_kind = 'field' AND nullif(in_ast->>'path', '') IS NOT NULL THEN
        RETURN ARRAY[in_ast->>'path'];
    ELSIF v_kind = 'agg' THEN
        RETURN a_skd_ast_field_paths(in_ast->'arg');
    ELSIF v_kind = 'unary' THEN
        RETURN a_skd_ast_field_paths(in_ast->'operand');
    ELSIF v_kind = 'binary' THEN
        RETURN a_skd_ast_field_paths(in_ast->'left') || a_skd_ast_field_paths(in_ast->'right');
    END IF;
    RETURN ARRAY[]::text[];
END;
$$;
REVOKE ALL ON FUNCTION a_skd_ast_field_paths(jsonb) FROM PUBLIC, r1_runtime;

-- SKAZ-02: Extract all active filter field paths recursively (across AND / OR / NOT groups).
CREATE OR REPLACE FUNCTION a_skd_filter_fields(in_filters jsonb)
RETURNS text[]
LANGUAGE plpgsql IMMUTABLE AS
$$
DECLARE
    v_out text[] := ARRAY[]::text[];
    v_item jsonb;
BEGIN
    IF in_filters IS NULL OR jsonb_typeof(in_filters) <> 'array' THEN
        RETURN v_out;
    END IF;
    FOR v_item IN SELECT value FROM jsonb_array_elements(in_filters) LOOP
        IF jsonb_typeof(v_item) <> 'object' OR coalesce((v_item->>'use')::boolean, true) = false THEN
            CONTINUE;
        END IF;
        IF v_item->>'kind' = 'group' THEN
            v_out := v_out || a_skd_filter_fields(v_item->'items');
        ELSE
            IF nullif(v_item->>'field', '') IS NOT NULL THEN
                v_out := array_append(v_out, v_item->>'field');
            END IF;
            IF nullif(v_item->>'rightField', '') IS NOT NULL THEN
                v_out := array_append(v_out, v_item->>'rightField');
            END IF;
        END IF;
    END LOOP;
    RETURN v_out;
END;
$$;
REVOKE ALL ON FUNCTION a_skd_filter_fields(jsonb) FROM PUBLIC, r1_runtime;

CREATE OR REPLACE FUNCTION a_skd_merge_variant_settings(
    in_report a_skd_report_map,
    in_base jsonb,
    in_user jsonb
) RETURNS jsonb
LANGUAGE plpgsql STABLE AS
$$
DECLARE
    v_eff jsonb := coalesce(in_base, '{}'::jsonb);
    v_catalog jsonb := '[]'::jsonb;
    v_levels jsonb;
    v_cond jsonb;
    v_calc jsonb;
    v_shown jsonb;
    v_error text;
    v_key text;
    v_res_name text;
    v_res_def jsonb;
    v_new_res jsonb := '[]'::jsonb;
    v_var jsonb;
    v_pivot jsonb;
    v_records boolean;
BEGIN
    IF in_user IS NULL OR jsonb_typeof(in_user) <> 'object' THEN
        RETURN v_eff;
    END IF;

    IF in_user ? 'parameters' AND jsonb_typeof(in_user->'parameters') <> 'object' THEN
        RAISE SQLSTATE 'P2001' USING MESSAGE='Expected an object of report parameters.';
    END IF;
    IF in_user ? 'parameters' THEN
        v_eff := v_eff || jsonb_build_object('parameters', coalesce(v_eff->'parameters', '{}') || (in_user->'parameters'));
    END IF;
    IF in_user ? 'selection' AND jsonb_typeof(in_user->'selection') = 'array' THEN
        v_eff := v_eff || jsonb_build_object('selection', in_user->'selection');
    END IF;
    IF in_user ? 'order' AND jsonb_typeof(in_user->'order') = 'array' THEN
        v_eff := v_eff || jsonb_build_object('order', in_user->'order');
    END IF;
    IF in_user ? 'filter' AND jsonb_typeof(in_user->'filter') = 'array' THEN
        v_eff := v_eff || jsonb_build_object('filter', in_user->'filter');
    END IF;
    IF in_user ? 'groupFilters' AND jsonb_typeof(in_user->'groupFilters') = 'array' THEN
        v_eff := v_eff || jsonb_build_object('groupFilters', in_user->'groupFilters');
    END IF;
    IF in_user ? 'groupFields' AND jsonb_typeof(in_user->'groupFields') = 'array' THEN
        v_eff := v_eff || jsonb_build_object('groupFields', in_user->'groupFields');
    END IF;
    IF in_user ? 'groupTypes' AND jsonb_typeof(in_user->'groupTypes') = 'object' THEN
        v_eff := v_eff || jsonb_build_object('groupTypes', coalesce(v_eff->'groupTypes', '{}'::jsonb) || (in_user->'groupTypes'));
    END IF;
    -- Missing overrides inherit the variant. Invalid overrides must never
    -- replace a working profile, including when sent directly to execute.
    IF in_user ? 'detailMode' AND coalesce(in_user->>'detailMode','') NOT IN ('records','aggregated') THEN
        RAISE SQLSTATE 'P2001' USING MESSAGE='Invalid detailMode. Choose records or aggregated.';
    END IF;
    IF in_user ? 'totalsPlacement' AND coalesce(in_user->>'totalsPlacement','') NOT IN ('begin','end','none') THEN
        RAISE SQLSTATE 'P2001' USING MESSAGE='Invalid totalsPlacement. Choose begin, end or none.';
    END IF;
    FOREACH v_key IN ARRAY ARRAY['detailMode','totalsPlacement','includeDetails','showGrandTotal'] LOOP
        IF NOT in_user ? v_key THEN CONTINUE; END IF;
        IF v_key IN ('includeDetails','showGrandTotal') AND jsonb_typeof(in_user->v_key) <> 'boolean' THEN
            RAISE SQLSTATE 'P2001' USING MESSAGE=format('Invalid %s. Choose true or false.',v_key);
        END IF;
        v_eff := v_eff || jsonb_build_object(v_key,in_user->v_key);
    END LOOP;
    IF in_user ? 'appearance' AND jsonb_typeof(in_user->'appearance') = 'array' THEN
        v_eff := v_eff || jsonb_build_object('appearance', in_user->'appearance');
    END IF;
    IF in_user ? 'structure' AND jsonb_typeof(in_user->'structure') = 'array' AND jsonb_array_length(in_user->'structure') > 0 THEN
        v_eff := v_eff || jsonb_build_object('structure', in_user->'structure');
    END IF;
    IF in_user ? 'templateBindings' AND jsonb_typeof(in_user->'templateBindings') = 'array' THEN
        v_eff := v_eff || jsonb_build_object('templateBindings', in_user->'templateBindings');
    END IF;
    IF in_user ? 'pivot' THEN
        v_pivot := in_user->'pivot';
        IF jsonb_typeof(v_pivot) = 'null' THEN
            v_eff := v_eff || jsonb_build_object('pivot', 'null'::jsonb);
        ELSIF jsonb_typeof(v_pivot) = 'object'
              AND coalesce(btrim(v_pivot->>'rowField'), '') <> ''
              AND coalesce(btrim(v_pivot->>'colField'), '') <> '' THEN
            v_eff := v_eff || jsonb_build_object('pivot', v_pivot);
        END IF;
    END IF;

    -- Only expressions owned by this publication are eligible. Keep the
    -- current variant first so an override cannot leak across variants.
    -- SKAZ-02: If variant overrides queryText (availableFields present), exclude resources referencing unavailable columns!
    SELECT coalesce(jsonb_agg(rule ORDER BY n),'[]') INTO v_catalog FROM (
        SELECT DISTINCT ON (r->>'name') r AS rule, n FROM jsonb_array_elements(
            coalesce(in_base->'resources','[]') || coalesce(
                (SELECT jsonb_agg(r) FROM jsonb_array_elements(in_report.variants) v
                   CROSS JOIN LATERAL jsonb_array_elements(v->'resources') r),'[]') ||
            coalesce(in_report.default_settings->'resources','[]')
        ) WITH ORDINALITY a(r,n)
        WHERE NOT (coalesce(in_report.hidden_fields,'[]') || coalesce(in_base->'hiddenFields','[]')) ? (r->>'name')
          AND (
              jsonb_typeof(in_base->'availableFields') IS DISTINCT FROM 'array'
              OR NOT EXISTS (
                  SELECT 1 FROM unnest(a_skd_ast_field_paths(r->'ast')) AS ref_f
                   WHERE NOT ((in_base->'availableFields') ? ref_f)
              )
          )
        ORDER BY r->>'name', n
    ) catalog;
    IF in_user ? 'resources' THEN
        IF jsonb_typeof(in_user->'resources') <> 'array' THEN
            RAISE SQLSTATE 'P2001' USING MESSAGE='Select one or more published resources.';
        END IF;
        FOR v_res_def IN SELECT value FROM jsonb_array_elements(in_user->'resources') LOOP
            v_res_name := CASE WHEN jsonb_typeof(v_res_def)='string' THEN v_res_def #>> '{}' ELSE v_res_def->>'name' END;
            SELECT c INTO v_var FROM jsonb_array_elements(v_catalog) c
             WHERE c->>'name'=v_res_name OR c->>'dataPath'=v_res_name LIMIT 1;
            IF v_var IS NULL THEN
                RAISE SQLSTATE 'P2001' USING MESSAGE=format('Unknown report resource %s. Select a published formula in Structure or reset settings.',v_res_name);
            END IF;
            IF NOT v_new_res @> jsonb_build_array(v_var) THEN v_new_res := v_new_res || jsonb_build_array(v_var); END IF;
        END LOOP;
        v_eff := v_eff || jsonb_build_object('resources', v_new_res);
    END IF;

    v_pivot := v_eff->'pivot';
    IF in_user ? 'pivot' AND jsonb_typeof(in_user->'pivot') <> 'null' AND
        (jsonb_typeof(in_user->'pivot') <> 'object' OR coalesce(in_user->'pivot'->>'rowField','')=''
            OR coalesce(in_user->'pivot'->>'colField','')='') THEN
        RAISE SQLSTATE 'P2001' USING MESSAGE='Choose both pivot axes or clear both.';
    END IF;
    IF jsonb_typeof(v_pivot)='object' THEN
        IF v_pivot->>'rowField'=v_pivot->>'colField' THEN
            RAISE SQLSTATE 'P2001' USING MESSAGE='Choose different fields for the row and column axes.';
        END IF;
        v_levels := jsonb_build_array(v_pivot->>'rowField',v_pivot->>'colField');
    ELSE
        v_levels := coalesce(v_eff->'groupFields','[]');
    END IF;
    -- Check stored levels even when the pivot axes temporarily replace them.
    SELECT g INTO v_key FROM jsonb_array_elements_text(v_eff->'groupFields') g
      GROUP BY g HAVING count(*)>1 LIMIT 1;
    IF v_key IS NOT NULL THEN
        RAISE SQLSTATE 'P2001' USING MESSAGE=format('Duplicate grouping %s. Remove the repeated level in Structure.',v_key);
    END IF;
    FOR v_key IN SELECT DISTINCT g FROM jsonb_array_elements_text(v_levels || coalesce(v_eff->'groupFields','[]')) g LOOP
        IF NOT EXISTS (SELECT FROM jsonb_array_elements(in_report.public_fields) f
          WHERE coalesce(f->>'dataPath',f->>'path',f->>'field')=v_key AND coalesce((f->'restrictions'->>'group')::boolean,true)
            AND NOT (coalesce(in_report.hidden_fields,'[]') || coalesce(in_base->'hiddenFields','[]')) ? v_key
            AND NOT coalesce((f->>'isHiddenKey')::boolean,false)
            AND (jsonb_typeof(in_base->'availableFields') IS DISTINCT FROM 'array'
                 OR (in_base->'availableFields') ? v_key
                 OR (strpos(v_key,'.') > 0 AND (in_base->'availableFields') ? split_part(v_key,'.',1)))
            AND (jsonb_typeof(v_eff->'balanceConfig') IS DISTINCT FROM 'object' OR
                 coalesce((f->'role'->>'dimension')::boolean,false) OR f->'role'->>'periodNumber' IS NOT NULL)) THEN
            RAISE SQLSTATE 'P2001' USING MESSAGE=format('Unavailable grouping or axis %s. Select a groupable field in Structure.',v_key);
        END IF;
    END LOOP;
    FOR v_key IN SELECT unnest(ARRAY['filter','groupFilters','groupFields','selection','order']) LOOP
        IF in_user ? v_key AND jsonb_typeof(in_user->v_key)<>'array' THEN
            RAISE SQLSTATE 'P2001' USING MESSAGE=format('Invalid %s. Correct or reset settings.',v_key);
        END IF;
    END LOOP;
    FOR v_key IN SELECT jsonb_array_elements_text(in_user->'selection') LOOP
        IF NOT EXISTS (SELECT FROM jsonb_array_elements(in_report.public_fields) f
            WHERE coalesce(f->>'dataPath',f->>'path',f->>'field')=v_key
              AND NOT (coalesce(in_report.hidden_fields,'[]') || coalesce(in_base->'hiddenFields','[]')) ? v_key
              AND NOT coalesce((f->>'isHiddenKey')::boolean,false)
              AND coalesce((f->'restrictions'->>'field')::boolean,true)
              AND (jsonb_typeof(in_base->'availableFields') IS DISTINCT FROM 'array'
                   OR (in_base->'availableFields') ? v_key
                   OR (strpos(v_key,'.') > 0 AND (in_base->'availableFields') ? split_part(v_key,'.',1)))) THEN
            RAISE SQLSTATE 'P2001' USING MESSAGE=format('Unavailable selection field %s. Remove it in Selection or reset settings.',v_key);
        END IF;
    END LOOP;
    FOR v_cond IN SELECT value FROM jsonb_array_elements(in_user->'order') LOOP
        v_key := v_cond->>'field';
        IF NOT EXISTS (SELECT FROM jsonb_array_elements(in_report.public_fields) f
            WHERE coalesce(f->>'dataPath',f->>'path',f->>'field')=v_key
              AND NOT (coalesce(in_report.hidden_fields,'[]') || coalesce(in_base->'hiddenFields','[]')) ? v_key
              AND NOT coalesce((f->>'isHiddenKey')::boolean,false)
              AND coalesce((f->'restrictions'->>'order')::boolean,true)
              AND (jsonb_typeof(in_base->'availableFields') IS DISTINCT FROM 'array'
                   OR (in_base->'availableFields') ? v_key
                   OR (strpos(v_key,'.') > 0 AND (in_base->'availableFields') ? split_part(v_key,'.',1)))) THEN
            RAISE SQLSTATE 'P2001' USING MESSAGE=format('Unavailable order field %s. Choose another field in Order or reset settings.',v_key);
        END IF;
        IF coalesce(v_cond->>'dir','') NOT IN ('asc','desc') THEN
            RAISE SQLSTATE 'P2001' USING MESSAGE=format('Invalid direction %s for %s. Choose Asc or Desc in Order.',v_cond->>'dir',v_key);
        END IF;
    END LOOP;
    -- SKAZ-02: Reject user filters (incl. OR/NOT groups) targeting fields absent from variant's query projection (e.g. MovementsOnly)!
    IF jsonb_typeof(in_base->'availableFields') = 'array' THEN
        FOREACH v_key IN ARRAY a_skd_filter_fields(coalesce(v_eff->'filter','[]')) LOOP
            IF v_key IS NOT NULL AND NOT ((in_base->'availableFields') ? v_key)
               AND NOT ((in_base->'availableFields') ? split_part(v_key,'.',1)) THEN
                RAISE SQLSTATE 'P2001' USING MESSAGE=format('Field %s is not available in variant %s. Choose an available field or switch variants.', v_key, coalesce(in_base->>'name', 'current'));
            END IF;
        END LOOP;
    END IF;
    IF jsonb_typeof(v_eff->'balanceConfig')='object' THEN
        -- Balance rows have one visibility switch. Older grouped profiles
        -- used includeDetails=false alongside the default records mode.
        IF v_levels='[]' THEN
            IF v_eff->>'detailMode'='aggregated' THEN
                RAISE SQLSTATE 'P2001' USING MESSAGE='Aggregated balances require a grouping. Select Records or restore a level in Structure.';
            END IF;
            v_records := true;
        ELSE
            v_records := coalesce((in_user->>'includeDetails')::boolean, in_user->>'detailMode'='records',
                                  (in_base->>'includeDetails')::boolean, in_base->>'detailMode'='records', true);
        END IF;
        v_eff := v_eff || jsonb_build_object('includeDetails',v_records,
            'detailMode',CASE WHEN v_records THEN 'records' ELSE 'aggregated' END);
    END IF;
    v_error := a_skd_validate_filters(coalesce(v_eff->'filter','[]') || coalesce(v_eff->'groupFilters','[]'),in_report.public_fields);
    IF v_error IS NOT NULL THEN RAISE SQLSTATE 'P2001' USING MESSAGE=v_error; END IF;
    v_calc := coalesce(v_eff->'resources','[]');
    FOR v_cond IN SELECT c FROM jsonb_array_elements(v_eff->'groupFilters') c WHERE coalesce((c->>'use')::boolean,true) LOOP
        v_key := v_cond->>'groupField';
        v_res_name := v_cond->>'field';
        IF v_key IS NULL OR NOT v_levels ? v_key THEN
            RAISE SQLSTATE 'P2001' USING MESSAGE=format('Filter on %s requires group %s. Restore the level, change its scope or disable it.',v_res_name,v_key);
        END IF;
        SELECT r INTO v_var FROM jsonb_array_elements(v_catalog) r WHERE r->>'name'=v_res_name;
        IF v_var IS NULL AND v_res_name<>v_key THEN
            RAISE SQLSTATE 'P2001' USING MESSAGE=format('Group %s cannot filter %s. Select a published resource or Records.',v_key,v_res_name);
        END IF;
        IF v_var IS NOT NULL AND NOT v_calc @> jsonb_build_array(v_var) THEN v_calc:=v_calc || jsonb_build_array(v_var); END IF;
    END LOOP;
    SELECT coalesce(jsonb_agg(r),'[]') INTO v_shown FROM jsonb_array_elements(v_eff->'resources') r
     WHERE NOT (in_user ? 'selection') OR (in_user->'selection') ? (r->>'name')
        OR NOT EXISTS (SELECT FROM jsonb_array_elements(in_report.public_fields) f WHERE coalesce(f->>'dataPath',f->>'path')=r->>'name');
    IF v_shown='[]' AND jsonb_typeof(v_pivot)='object' THEN
        RAISE SQLSTATE 'P2001' USING MESSAGE='A pivot needs a visible resource. Check Resources and Selection.';
    END IF;
    -- SKAZ-01: Merge all active calculationResources (including dynamically added published resources
    -- such as quantity_receipt$, quantity_expense$, amount_turnover_dt$, amount_turnover_ct$) into
    -- balanceConfig.formulas so balance totals, groupFilter, pivot, details, Print, and XLSX all compute them!
    IF jsonb_typeof(v_eff->'balanceConfig') = 'object' THEN
        DECLARE
            v_bc_formulas jsonb := coalesce(v_eff->'balanceConfig'->'formulas', '[]'::jsonb);
            v_r jsonb;
            v_rf jsonb;
            v_rpath text;
        BEGIN
            FOR v_r IN SELECT value FROM jsonb_array_elements(v_calc) LOOP
                v_rpath := coalesce(v_r->>'dataPath', v_r->>'name');
                IF v_rpath IS NULL THEN CONTINUE; END IF;
                IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_bc_formulas) bf WHERE bf->>'dataPath' = v_rpath) THEN
                    IF jsonb_typeof(v_r->'formulas') = 'array' AND jsonb_array_length(v_r->'formulas') > 0 THEN
                        FOR v_rf IN SELECT value FROM jsonb_array_elements(v_r->'formulas') LOOP
                            v_bc_formulas := v_bc_formulas || jsonb_build_array(v_rf);
                        END LOOP;
                    ELSIF v_r ? 'ast' AND v_r ? 'expression' THEN
                        v_bc_formulas := v_bc_formulas || jsonb_build_array(jsonb_build_object(
                            'dataPath', v_rpath,
                            'expression', v_r->>'expression',
                            'ast', v_r->'ast',
                            'scope', '*',
                            'scopeKind', 'universal'
                        ));
                    END IF;
                END IF;
            END LOOP;
            v_eff := jsonb_set(v_eff, '{balanceConfig,formulas}', v_bc_formulas, true);
        END;
    END IF;
    v_eff := v_eff || jsonb_build_object('calculationResources',v_calc,'shownResources',v_shown,
        'resourceCatalog',(SELECT coalesce(jsonb_agg(jsonb_build_object('name',c->>'name','title',coalesce(c->>'title',c->>'name'))),'[]')
             FROM jsonb_array_elements(v_catalog) c),
        'hiddenResources',(SELECT coalesce(jsonb_agg(c->>'name'),'[]') FROM jsonb_array_elements(v_catalog) c
            WHERE NOT EXISTS(SELECT FROM jsonb_array_elements(v_shown) sh WHERE sh->>'name'=c->>'name')));
    RETURN v_eff || jsonb_build_object('parameters', a_skd_typed_parameters(in_report,
        a_skd_parameter_values(in_report, v_eff, '{}')));
END;
$$;
REVOKE ALL ON FUNCTION a_skd_merge_variant_settings(a_skd_report_map, jsonb, jsonb) FROM PUBLIC, r1_runtime;

CREATE OR REPLACE FUNCTION a_skd_build_effective_settings_dto(in_variant jsonb)
RETURNS jsonb
LANGUAGE sql IMMUTABLE AS
$$
    SELECT jsonb_build_object(
        'selection', coalesce(in_variant->'selection', '[]'::jsonb),
        'order', coalesce(in_variant->'order', '[]'::jsonb),
        'filter', coalesce(in_variant->'filter', '[]'::jsonb),
        'groupFilters', coalesce(in_variant->'groupFilters', '[]'::jsonb),
        'groupFields', coalesce(in_variant->'groupFields', '[]'::jsonb),
        'groupTypes', coalesce(in_variant->'groupTypes', '{}'::jsonb),
        'pivot', CASE WHEN jsonb_typeof(in_variant->'pivot') = 'object' THEN in_variant->'pivot' ELSE NULL END,
        'detailMode', coalesce(in_variant->>'detailMode', 'records'),
        'includeDetails', coalesce((in_variant->>'includeDetails')::boolean, true),
        'showGrandTotal', coalesce((in_variant->>'showGrandTotal')::boolean,true),
        'totalsPlacement', coalesce(in_variant->>'totalsPlacement', 'begin'),
        'resources', coalesce((
            SELECT jsonb_agg(coalesce(r->>'name', r->>'dataPath'))
              FROM jsonb_array_elements(coalesce(in_variant->'resources', '[]'::jsonb)) r
        ), '[]'::jsonb),
        'appearance', coalesce(in_variant->'appearance', '[]'::jsonb),
        'parameters', coalesce(in_variant->'parameters', '{}'::jsonb)
    );
$$;
REVOKE ALL ON FUNCTION a_skd_build_effective_settings_dto(jsonb) FROM PUBLIC, r1_runtime;

-- ---------------------------------------------------------------------------
-- 5b. ID-Only Wire Codec, UserSettings Catalog, Refresh & Custom Variants (Wave 1)
-- ---------------------------------------------------------------------------
-- 5a. Wave 2: Dot-Walk attr_ref Resolution, Strict md_union Prohibition,
--     Lazy Tree Expansion & Deduplicated LEFT OUTER JOIN Synthesis under RLS
-- ---------------------------------------------------------------------------

-- The caller supplies neither the site nor this set. Resolve once per request
-- from published tables and the same effective read bit used by the UI.
CREATE OR REPLACE FUNCTION a_skd_readable_refs(ctx a_ctx) RETURNS text[]
LANGUAGE plpgsql STABLE AS $$
DECLARE
    allowed text[];
    caps jsonb;
BEGIN
    IF ctx.site IS NULL OR to_regclass(format('%I.a_type_map',current_schema())) IS NULL THEN
        RETURN ARRAY[]::text[];
    END IF;
    caps := a_capabilities(ctx)->'types';
    SELECT array_agg(t.id) INTO allowed FROM a_type_map t
     WHERE t.t_typ = 't' AND t.id <> '1f830' AND ctx.site = ANY(t.sites)
       AND t.typ IN ('md_catalog','md_document','md_enum','md_characteristic_type_plan','md_chart_of_accounts','md_exchange_plan')
       AND (coalesce((caps->>(('x'||right(t.id,4))::bit(16)::int)::text)::int,0) & 1) = 1;
    RETURN coalesce(allowed,ARRAY[]::text[]);
END;
$$;
REVOKE ALL ON FUNCTION a_skd_readable_refs(a_ctx) FROM PUBLIC, r1_runtime;

CREATE OR REPLACE FUNCTION a_skd_map_pg_type_to_scalar_kind(in_t_typ text, in_typ text)
RETURNS text
LANGUAGE sql IMMUTABLE AS
$$
    SELECT CASE
        WHEN in_typ = 'md_number' THEN 'decimal'
        WHEN in_typ = 'md_boolean' THEN 'boolean'
        WHEN in_typ = 'md_temporal' THEN 'timestamp'
        WHEN in_t_typ IN ('f', 't') OR in_typ IN (
            'md_catalog', 'md_document', 'md_enum', 'md_site',
            'md_chart_of_accounts', 'md_characteristic_type_plan', 'md_exchange_plan'
        ) THEN 'ref'
        ELSE 'string'
    END;
$$;
REVOKE ALL ON FUNCTION a_skd_map_pg_type_to_scalar_kind(text, text) FROM PUBLIC, r1_runtime;

CREATE OR REPLACE FUNCTION a_skd_human_field_title(in_field_name text)
RETURNS text
LANGUAGE sql IMMUTABLE AS
$$
    SELECT initcap(replace(rtrim(coalesce(in_field_name, ''), '$'), '_', ' '));
$$;
REVOKE ALL ON FUNCTION a_skd_human_field_title(text) FROM PUBLIC, r1_runtime;

DROP FUNCTION IF EXISTS a_skd_resolve_dot_path(jsonb, text[], jsonb);
CREATE OR REPLACE FUNCTION a_skd_resolve_dot_path(
    in_refs text[],
    in_public_fields jsonb,
    in_hidden text[],
    in_path_ids jsonb,
    OUT out_data_path text,
    OUT out_title text,
    OUT out_scalar_kind text,
    OUT out_hops jsonb,
    OUT out_terminal_col text,
    OUT out_restrictions jsonb,
    OUT out_is_union boolean,
    OUT out_is_embedded boolean,
    OUT out_target_table_id text,
    OUT out_expandable boolean,
    OUT out_error text
)
LANGUAGE plpgsql STABLE AS
$$
DECLARE
    c_max_depth CONSTANT integer := 6;
    v_len integer;
    v_root_id integer;
    v_root jsonb;
    v_root_path text;
    v_root_col text;
    v_root_title text;
    v_cur_table_id text;
    v_cur_table_name text;
    v_cur_t_typ text;
    v_cur_typ text;
    v_cur_ref_fam boolean;
    v_cur_ref_cnt integer;
    v_i integer;
    v_attr_id integer;
    v_fname text;
    v_ftyp text;
    v_ft_id text;
    v_ft_t_typ text;
    v_ft_typ text;
    v_next_table_id text;
    v_next_table_name text;
    v_next_t_typ text;
    v_next_typ text;
    v_next_ref_fam boolean;
    v_next_ref_cnt integer;
    v_is_last boolean;
    v_hop_is_union boolean;
    v_hop_is_embedded boolean;
    v_prefix_arr jsonb;
    v_prev_prefix_key text;
    v_schema text := current_schema();
BEGIN
    out_hops := '[]'::jsonb;
    out_is_union := false;
    out_is_embedded := false;
    out_expandable := false;

    IF in_path_ids IS NULL OR jsonb_typeof(in_path_ids) <> 'array' THEN
        out_error := 'Field path must be a non-empty integer ID array.';
        RETURN;
    END IF;
    v_len := jsonb_array_length(in_path_ids);
    IF v_len < 2 THEN
        out_error := 'Dot-walk field path must contain at least 2 IDs.';
        RETURN;
    END IF;
    IF v_len > c_max_depth THEN
        out_error := format('Field path exceeds maximum dot-walk depth of %s.', c_max_depth);
        RETURN;
    END IF;

    FOR v_i IN 0 .. v_len - 1 LOOP
        IF NOT pg_input_is_valid(in_path_ids->>v_i, 'integer') OR (in_path_ids->>v_i)::integer = 0 THEN
            out_error := 'Field path IDs must be non-zero integers.';
            RETURN;
        END IF;
    END LOOP;

    v_root_id := (in_path_ids->>0)::integer;
    SELECT pf INTO v_root
      FROM jsonb_array_elements(coalesce(in_public_fields, '[]'::jsonb)) WITH ORDINALITY AS t(pf, ord)
     WHERE coalesce(
               CASE WHEN pg_input_is_valid(pf->>'logicalId', 'integer') THEN (pf->>'logicalId')::integer ELSE NULL END,
               ord::integer
           ) = v_root_id
     LIMIT 1;
    IF v_root IS NULL THEN
        out_error := format('Unknown root field id: %s', v_root_id);
        RETURN;
    END IF;

    v_root_path := coalesce(v_root->>'dataPath', v_root->>'path', v_root->>'field');
    v_root_col := coalesce(v_root->>'field', v_root_path);
    v_root_title := coalesce(nullif(v_root->>'title', ''), a_skd_human_field_title(v_root_path));
    out_restrictions := v_root->'restrictions';

    IF (in_hidden IS NOT NULL AND v_root_path = ANY(in_hidden)) OR coalesce((v_root->>'isHiddenKey')::boolean, false) THEN
        out_error := format('Root field %s is hidden and cannot be expanded.', v_root_path);
        RETURN;
    END IF;

    -- Strict prohibition on descending into declared union fields (Owner Invariant #5)
    IF coalesce((v_root->>'isUnion')::boolean, false)
       OR coalesce(v_root->>'valueRole', '') IN ('attr_ref_union', 'attr_scalar_ref_union') THEN
        out_is_union := true;
        out_error := format('Field path cannot traverse through a union field (%s).', v_root_path);
        RETURN;
    END IF;

    IF coalesce((v_root->>'isEmbedded')::boolean, false)
       OR coalesce(v_root->>'valueRole', '') = 'attr_memory' THEN
        out_is_embedded := true;
        out_error := format('Embedded object traversal is not supported (%s).', v_root_path);
        RETURN;
    END IF;

    v_cur_table_id := nullif(btrim(coalesce(v_root->>'valueTypeHexId', '')), '');
    IF v_cur_table_id IS NULL THEN
        out_error := format('Field %s is not an expandable reference.', v_root_path);
        RETURN;
    END IF;

    IF to_regclass(format('%I.a_type_map', v_schema)) IS NULL
       OR to_regclass(format('%I.a_type_field_map', v_schema)) IS NULL THEN
        out_error := 'Metadata catalog tables (a_type_map / a_type_field_map) are unavailable.';
        RETURN;
    END IF;

    EXECUTE format(
        'SELECT id, type_name, t_typ::text, typ::text, coalesce(reference_family, false), coalesce(cardinality(reference_type_ids), 0)
           FROM %I.a_type_map
          WHERE id = ANY($2) AND (id = $1 OR (length($1) = 4 AND id = ''1'' || $1))
          ORDER BY (t_typ = ''t'') DESC
          LIMIT 1',
        v_schema
    ) INTO v_cur_table_id, v_cur_table_name, v_cur_t_typ, v_cur_typ, v_cur_ref_fam, v_cur_ref_cnt
      USING v_cur_table_id, in_refs;

    IF v_cur_table_id IS NULL THEN
        out_error := format('Reference target type for %s was not found in published metadata.', v_root_path);
        RETURN;
    END IF;
    IF v_cur_t_typ = 'u' OR v_cur_typ IN ('md_ref_union', 'md_scalar_ref_union') OR v_cur_ref_fam OR v_cur_ref_cnt > 1 THEN
        out_is_union := true;
        out_error := format('Field path cannot traverse through a union field (%s).', v_root_path);
        RETURN;
    END IF;
    IF v_cur_t_typ <> 't' OR v_cur_typ = 'md_memory_object' THEN
        out_error := format('Reference target %s is not a persistent table.', v_cur_table_name);
        RETURN;
    END IF;

    v_prefix_arr := jsonb_build_array(v_root_id);
    v_prev_prefix_key := v_prefix_arr::text;
    out_hops := jsonb_build_array(jsonb_build_object(
        'prefixKey', v_prev_prefix_key,
        'parentPrefixKey', NULL,
        'leftCol', v_root_col,
        'targetTable', v_cur_table_name,
        'targetTableId', v_cur_table_id
    ));
    out_data_path := v_root_path;
    out_title := v_root_title;

    FOR v_i IN 1 .. v_len - 1 LOOP
        v_attr_id := (in_path_ids->>v_i)::integer;
        v_is_last := (v_i = v_len - 1);

        IF v_attr_id IN (-16, -17, -15) THEN
            out_error := format('Internal system field id %s is not available in SKD dot-walk.', v_attr_id);
            RETURN;
        END IF;

        v_fname := NULL;
        EXECUTE format(
            'SELECT field_name, field_typ::text, field_type_id, field_type_t_typ::text, field_type_typ::text
               FROM %I.a_type_field_map
              WHERE owner_id = $1 AND field_id = $2 AND field_type_typ::text <> ''md_blob''
              LIMIT 1',
            v_schema
        ) INTO v_fname, v_ftyp, v_ft_id, v_ft_t_typ, v_ft_typ
          USING v_cur_table_id, v_attr_id::text;

        IF v_fname IS NULL THEN
            out_error := format('Field id %s does not exist on %s.', v_attr_id, v_cur_table_name);
            RETURN;
        END IF;
        IF v_ftyp = 't' THEN
            out_error := format('Tabular section %s cannot be traversed via dot-walk.', v_fname);
            RETURN;
        END IF;

        v_hop_is_union := (v_ft_t_typ = 'u' OR v_ft_typ IN ('md_ref_union', 'md_scalar_ref_union'));
        v_hop_is_embedded := (v_ft_t_typ IN ('c', 's') OR v_ft_typ = 'md_memory_object');
        out_data_path := out_data_path || '.' || v_fname;
        IF out_data_path = ANY(in_hidden) THEN
            out_error := 'This report field is unavailable.';
            RETURN;
        END IF;
        out_title := out_title || ' · ' || a_skd_human_field_title(v_fname);

        IF NOT v_is_last THEN
            IF v_hop_is_union THEN
                out_is_union := true;
                out_error := format('Field path cannot traverse through a union field (%s).', out_data_path);
                RETURN;
            END IF;
            IF v_hop_is_embedded THEN
                out_is_embedded := true;
                out_error := format('Embedded object traversal is not supported (%s).', out_data_path);
                RETURN;
            END IF;
            IF v_ft_t_typ NOT IN ('f', 't') THEN
                out_error := format('Intermediate field %s is not a reference.', out_data_path);
                RETURN;
            END IF;

            v_next_table_id := NULL;
            EXECUTE format(
                'SELECT id, type_name, t_typ::text, typ::text, coalesce(reference_family, false), coalesce(cardinality(reference_type_ids), 0)
                   FROM %I.a_type_map
                  WHERE id = ANY($2) AND (id = $1 OR (length($1) = 4 AND id = ''1'' || $1))
                  ORDER BY (t_typ = ''t'') DESC
                  LIMIT 1',
                v_schema
            ) INTO v_next_table_id, v_next_table_name, v_next_t_typ, v_next_typ, v_next_ref_fam, v_next_ref_cnt
              USING v_ft_id, in_refs;

            IF v_next_table_id IS NULL THEN
                out_error := format('Target table for %s was not found in published metadata.', out_data_path);
                RETURN;
            END IF;
            IF v_next_t_typ = 'u' OR v_next_typ IN ('md_ref_union', 'md_scalar_ref_union') OR v_next_ref_fam OR v_next_ref_cnt > 1 THEN
                out_is_union := true;
                out_error := format('Field path cannot traverse through a union field (%s).', out_data_path);
                RETURN;
            END IF;
            IF v_next_t_typ <> 't' THEN
                out_error := format('Intermediate target %s is not a persistent table.', v_next_table_name);
                RETURN;
            END IF;

            v_prefix_arr := v_prefix_arr || jsonb_build_array(v_attr_id);
            out_hops := out_hops || jsonb_build_array(jsonb_build_object(
                'prefixKey', v_prefix_arr::text,
                'parentPrefixKey', v_prev_prefix_key,
                'leftCol', v_fname,
                'targetTable', v_next_table_name,
                'targetTableId', v_next_table_id
            ));
            v_prev_prefix_key := v_prefix_arr::text;
            v_cur_table_id := v_next_table_id;
            v_cur_table_name := v_next_table_name;
        ELSE
            out_terminal_col := v_fname;
            out_scalar_kind := a_skd_map_pg_type_to_scalar_kind(v_ft_t_typ, v_ft_typ);
            out_is_union := v_hop_is_union;
            out_is_embedded := v_hop_is_embedded;
            IF NOT v_hop_is_union AND NOT v_hop_is_embedded AND v_ft_t_typ IN ('f', 't') THEN
                EXECUTE format(
                    'SELECT id, t_typ::text, typ::text, coalesce(reference_family, false), coalesce(cardinality(reference_type_ids), 0)
                       FROM %I.a_type_map
                      WHERE id = ANY($2) AND (id = $1 OR (length($1) = 4 AND id = ''1'' || $1))
                      ORDER BY (t_typ = ''t'') DESC
                      LIMIT 1',
                    v_schema
                ) INTO v_next_table_id, v_next_t_typ, v_next_typ, v_next_ref_fam, v_next_ref_cnt
                  USING v_ft_id, in_refs;
                IF v_next_table_id IS NOT NULL AND v_next_t_typ = 't'
                   AND NOT v_next_ref_fam AND v_next_ref_cnt <= 1
                   AND v_next_typ NOT IN ('md_ref_union', 'md_scalar_ref_union', 'md_memory_object') THEN
                    out_target_table_id := v_next_table_id;
                    out_expandable := (v_len < c_max_depth);
                ELSIF v_next_table_id IS NULL THEN
                    out_error := 'Reference field is unavailable.';
                    RETURN;
                ELSIF v_next_t_typ = 'u' OR v_next_ref_fam OR v_next_ref_cnt > 1 THEN
                    out_is_union := true;
                END IF;
            END IF;
        END IF;
    END LOOP;
END;
$$;
REVOKE ALL ON FUNCTION a_skd_resolve_dot_path(text[], jsonb, text[], jsonb) FROM PUBLIC, r1_runtime;

DROP FUNCTION IF EXISTS a_skd_resolve_dot_path_by_name(jsonb, text[], text) CASCADE;
CREATE OR REPLACE FUNCTION a_skd_resolve_dot_path_by_name(
    in_refs text[],
    in_public_fields jsonb,
    in_hidden text[],
    in_path_text text,
    OUT out_path_ids jsonb,
    OUT out_data_path text,
    OUT out_title text,
    OUT out_scalar_kind text,
    OUT out_hops jsonb,
    OUT out_terminal_col text,
    OUT out_restrictions jsonb,
    OUT out_target_table_id text,
    OUT out_is_union boolean,
    OUT out_is_embedded boolean,
    OUT out_expandable boolean,
    OUT out_error text
)
LANGUAGE plpgsql STABLE AS
$$
DECLARE
    v_parts text[] := string_to_array(btrim(coalesce(in_path_text, '')), '.');
    v_len integer := coalesce(cardinality(v_parts), 0);
    v_root jsonb;
    v_root_id integer;
    v_cur_table_id text;
    v_ids jsonb;
    v_i integer;
    v_fid text;
    v_ft_id text;
    v_ft_t_typ text;
    v_ft_typ text;
    v_schema text := current_schema();
    v_res record;
BEGIN
    out_hops := '[]'::jsonb;
    out_is_union := false;
    out_is_embedded := false;
    out_expandable := false;
    IF v_len < 2 THEN
        out_error := format('Not a multi-segment dot-walk path: %s', coalesce(in_path_text, ''));
        RETURN;
    END IF;

    SELECT pf, coalesce(CASE WHEN pg_input_is_valid(pf->>'logicalId', 'integer') THEN (pf->>'logicalId')::integer ELSE NULL END, ord::integer)
      INTO v_root, v_root_id
      FROM jsonb_array_elements(coalesce(in_public_fields, '[]'::jsonb)) WITH ORDINALITY AS t(pf, ord)
     WHERE coalesce(pf->>'dataPath', pf->>'path', pf->>'field') = v_parts[1]
        OR pf->>'field' = v_parts[1]
     LIMIT 1;
    IF v_root IS NULL THEN
        out_error := format('Unknown root field: %s', v_parts[1]);
        RETURN;
    END IF;
    IF coalesce((v_root->>'isUnion')::boolean, false)
       OR coalesce(v_root->>'valueRole', '') IN ('attr_ref_union', 'attr_scalar_ref_union') THEN
        out_error := format('Field path cannot traverse through a union field (%s).', v_parts[1]);
        RETURN;
    END IF;
    IF coalesce((v_root->>'isEmbedded')::boolean, false)
       OR coalesce(v_root->>'valueRole', '') = 'attr_memory' THEN
        out_error := format('Embedded object traversal is not supported (%s).', v_parts[1]);
        RETURN;
    END IF;

    v_cur_table_id := nullif(btrim(coalesce(v_root->>'valueTypeHexId', '')), '');
    IF v_cur_table_id IS NULL THEN
        out_error := format('Field %s is not an expandable reference.', v_parts[1]);
        RETURN;
    END IF;
    IF to_regclass(format('%I.a_type_map', v_schema)) IS NULL
       OR to_regclass(format('%I.a_type_field_map', v_schema)) IS NULL THEN
        out_error := 'Metadata catalog tables (a_type_map / a_type_field_map) are unavailable.';
        RETURN;
    END IF;

    EXECUTE format(
        'SELECT id FROM %I.a_type_map WHERE id = ANY($2) AND (id = $1 OR (length($1) = 4 AND id = ''1'' || $1)) ORDER BY (t_typ = ''t'') DESC LIMIT 1',
        v_schema
    ) INTO v_cur_table_id USING v_cur_table_id, in_refs;
    IF v_cur_table_id IS NULL THEN
        out_error := format('Reference target type for %s was not found.', v_parts[1]);
        RETURN;
    END IF;

    v_ids := jsonb_build_array(v_root_id);
    FOR v_i IN 2 .. v_len LOOP
        v_fid := NULL;
        EXECUTE format(
            'SELECT field_id, field_type_id, field_type_t_typ::text, field_type_typ::text
               FROM %I.a_type_field_map
              WHERE owner_id = $1 AND field_name = $2 AND field_type_typ::text <> ''md_blob''
              LIMIT 1',
            v_schema
        ) INTO v_fid, v_ft_id, v_ft_t_typ, v_ft_typ
          USING v_cur_table_id, v_parts[v_i];

        IF v_fid IS NULL OR NOT pg_input_is_valid(v_fid, 'integer') THEN
            out_error := format('Unknown dot-walk attribute %s in %s.', v_parts[v_i], in_path_text);
            RETURN;
        END IF;
        v_ids := v_ids || jsonb_build_array(v_fid::integer);

        IF v_i < v_len THEN
            IF v_ft_t_typ = 'u' OR v_ft_typ IN ('md_ref_union', 'md_scalar_ref_union') THEN
                out_error := format('Field path cannot traverse through a union field (%s).', v_parts[v_i]);
                RETURN;
            END IF;
            EXECUTE format(
                'SELECT id FROM %I.a_type_map WHERE id = ANY($2) AND (id = $1 OR (length($1) = 4 AND id = ''1'' || $1)) ORDER BY (t_typ = ''t'') DESC LIMIT 1',
                v_schema
            ) INTO v_cur_table_id USING v_ft_id, in_refs;
            IF v_cur_table_id IS NULL THEN
                out_error := format('Target table for %s was not found.', v_parts[v_i]);
                RETURN;
            END IF;
        END IF;
    END LOOP;

    SELECT * INTO v_res FROM a_skd_resolve_dot_path(in_refs, in_public_fields, in_hidden, v_ids);
    out_path_ids := v_ids;
    out_data_path := v_res.out_data_path;
    out_title := v_res.out_title;
    out_scalar_kind := v_res.out_scalar_kind;
    out_hops := v_res.out_hops;
    out_terminal_col := v_res.out_terminal_col;
    out_restrictions := v_res.out_restrictions;
    out_target_table_id := v_res.out_target_table_id;
    out_is_union := v_res.out_is_union;
    out_is_embedded := v_res.out_is_embedded;
    out_expandable := v_res.out_expandable;
    out_error := v_res.out_error;
END;
$$;
REVOKE ALL ON FUNCTION a_skd_resolve_dot_path_by_name(text[], jsonb, text[], text) FROM PUBLIC, r1_runtime;

-- UNF-SKD-04 + SKV2-01: Functional options helpers (defined before ref-expansion & settings wire decoders).
CREATE OR REPLACE FUNCTION a_skd_functional_options(ctx a_ctx)
RETURNS jsonb LANGUAGE plpgsql STABLE AS
$$
DECLARE
    v_caps jsonb;
BEGIN
    v_caps := a_capabilities(ctx);
    IF jsonb_typeof(v_caps->'functional_options') = 'object' THEN
        RETURN v_caps->'functional_options';
    END IF;
    RETURN '{}'::jsonb;
EXCEPTION WHEN OTHERS THEN
    RETURN '{}'::jsonb;
END;
$$;
REVOKE ALL ON FUNCTION a_skd_functional_options(a_ctx) FROM PUBLIC, r1_runtime;

CREATE OR REPLACE FUNCTION a_skd_disabled_option_name(
    in_item jsonb,
    in_options jsonb
) RETURNS text LANGUAGE plpgsql IMMUTABLE AS
$$
DECLARE
    v_opt text;
BEGIN
    IF in_item IS NULL OR jsonb_typeof(in_item) <> 'object'
       OR in_options IS NULL OR jsonb_typeof(in_options) <> 'object' OR in_options = '{}'::jsonb THEN
        RETURN NULL;
    END IF;
    v_opt := nullif(btrim(coalesce(in_item->>'functionalOptionsParameter', in_item->>'functional_options_parameter', '')), '');
    IF v_opt IS NOT NULL AND (in_options ? v_opt) AND coalesce((in_options->>v_opt)::boolean, true) = false THEN
        RETURN v_opt;
    END IF;
    IF jsonb_typeof(in_item->'functionalOptions') = 'array' THEN
        FOR v_opt IN SELECT value FROM jsonb_array_elements_text(in_item->'functionalOptions')
        LOOP
            IF (in_options ? v_opt) AND coalesce((in_options->>v_opt)::boolean, true) = false THEN
                RETURN v_opt;
            END IF;
        END LOOP;
    END IF;
    RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION a_skd_disabled_option_name(jsonb, jsonb) FROM PUBLIC, r1_runtime;

CREATE OR REPLACE FUNCTION a_skd_is_enabled_by_options(
    in_item jsonb,
    in_options jsonb
) RETURNS boolean LANGUAGE sql IMMUTABLE AS
$$
    SELECT a_skd_disabled_option_name(in_item, in_options) IS NULL;
$$;
REVOKE ALL ON FUNCTION a_skd_is_enabled_by_options(jsonb, jsonb) FROM PUBLIC, r1_runtime;

CREATE OR REPLACE FUNCTION a_skd_field_disabled_option(
    in_field_path text,
    in_public_fields jsonb,
    in_options jsonb
) RETURNS text LANGUAGE plpgsql IMMUTABLE AS
$$
DECLARE
    v_root text;
    v_pf jsonb;
    v_opt text;
BEGIN
    IF nullif(btrim(coalesce(in_field_path, '')), '') IS NULL
       OR in_options IS NULL OR jsonb_typeof(in_options) <> 'object' OR in_options = '{}'::jsonb THEN
        RETURN NULL;
    END IF;
    v_root := split_part(in_field_path, '.', 1);
    FOR v_pf IN
        SELECT pf FROM jsonb_array_elements(coalesce(in_public_fields, '[]'::jsonb)) pf
         WHERE coalesce(pf->>'dataPath', pf->>'path', pf->>'field') IN (in_field_path, v_root)
    LOOP
        v_opt := a_skd_disabled_option_name(v_pf, in_options);
        IF v_opt IS NOT NULL THEN RETURN v_opt; END IF;
    END LOOP;
    RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION a_skd_field_disabled_option(text, jsonb, jsonb) FROM PUBLIC, r1_runtime;

CREATE OR REPLACE FUNCTION a_skd_param_disabled_option(
    in_param_name text,
    in_parameters jsonb,
    in_options jsonb
) RETURNS text LANGUAGE plpgsql IMMUTABLE AS
$$
DECLARE
    v_p jsonb;
    v_opt text;
BEGIN
    IF nullif(btrim(coalesce(in_param_name, '')), '') IS NULL
       OR in_options IS NULL OR jsonb_typeof(in_options) <> 'object' OR in_options = '{}'::jsonb THEN
        RETURN NULL;
    END IF;
    SELECT p INTO v_p
      FROM jsonb_array_elements(coalesce(in_parameters, '[]'::jsonb)) p
     WHERE p->>'name' = in_param_name
     LIMIT 1;
    IF v_p IS NOT NULL THEN
        v_opt := a_skd_disabled_option_name(v_p, in_options);
        IF v_opt IS NOT NULL THEN RETURN v_opt; END IF;
    END IF;
    RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION a_skd_param_disabled_option(text, jsonb, jsonb) FROM PUBLIC, r1_runtime;

CREATE OR REPLACE FUNCTION a_skd_strip_disabled_filters(
    in_filters jsonb,
    in_public_fields jsonb,
    in_parameters jsonb,
    in_options jsonb,
    OUT out_filters jsonb,
    OUT out_diags jsonb
)
LANGUAGE plpgsql IMMUTABLE AS
$$
DECLARE
    v_f jsonb;
    v_sub_f jsonb;
    v_sub_d jsonb;
    v_opt text;
    v_target text;
BEGIN
    out_filters := '[]'::jsonb;
    out_diags := '[]'::jsonb;
    IF in_filters IS NULL OR jsonb_typeof(in_filters) <> 'array' THEN
        RETURN;
    END IF;
    IF in_options IS NULL OR jsonb_typeof(in_options) <> 'object' OR in_options = '{}'::jsonb THEN
        out_filters := in_filters;
        RETURN;
    END IF;

    FOR v_f IN SELECT value FROM jsonb_array_elements(in_filters)
    LOOP
        IF jsonb_typeof(v_f) <> 'object' THEN
            CONTINUE;
        END IF;
        IF v_f->>'kind' = 'group' THEN
            SELECT r.out_filters, r.out_diags INTO v_sub_f, v_sub_d
              FROM a_skd_strip_disabled_filters(v_f->'items', in_public_fields, in_parameters, in_options) r;
            out_diags := out_diags || coalesce(v_sub_d, '[]'::jsonb);
            IF jsonb_array_length(coalesce(v_f->'items', '[]'::jsonb)) = 0 OR jsonb_array_length(v_sub_f) > 0 THEN
                out_filters := out_filters || jsonb_build_array(jsonb_set(v_f, '{items}', v_sub_f));
            END IF;
            CONTINUE;
        END IF;

        v_target := coalesce(v_f->>'field', v_f->>'rightField', v_f->>'paramName', '?');
        v_opt := a_skd_field_disabled_option(v_f->>'field', in_public_fields, in_options);
        IF v_opt IS NULL AND nullif(btrim(coalesce(v_f->>'rightField', '')), '') IS NOT NULL THEN
            v_opt := a_skd_field_disabled_option(v_f->>'rightField', in_public_fields, in_options);
            IF v_opt IS NOT NULL THEN v_target := v_f->>'rightField'; END IF;
        END IF;
        IF v_opt IS NULL AND nullif(btrim(coalesce(v_f->>'paramName', '')), '') IS NOT NULL THEN
            v_opt := a_skd_param_disabled_option(v_f->>'paramName', in_parameters, in_options);
            IF v_opt IS NOT NULL THEN v_target := v_f->>'paramName'; END IF;
        END IF;

        IF v_opt IS NOT NULL THEN
            out_diags := out_diags || jsonb_build_array(jsonb_build_object(
                'code', 'functional_option_disabled',
                'severity', 'info',
                'functionalOption', v_opt,
                'field', v_target,
                'message', format('Filter on %s was excluded because functional option %s is disabled.', v_target, v_opt)
            ));
            CONTINUE;
        END IF;
        out_filters := out_filters || jsonb_build_array(v_f);
    END LOOP;
END;
$$;
REVOKE ALL ON FUNCTION a_skd_strip_disabled_filters(jsonb, jsonb, jsonb, jsonb) FROM PUBLIC, r1_runtime;

CREATE OR REPLACE FUNCTION a_skd_apply_functional_options_to_report(
    in_report a_skd_report_map,
    in_options jsonb,
    OUT out_report a_skd_report_map,
    OUT out_disabled_fields text[],
    OUT out_disabled_params text[]
)
LANGUAGE plpgsql IMMUTABLE AS
$$
DECLARE
    v_pub jsonb := '[]'::jsonb;
    v_params jsonb := '[]'::jsonb;
    v_hidden jsonb := coalesce(in_report.hidden_fields, '[]'::jsonb);
    v_f jsonb;
    v_p jsonb;
    v_name text;
BEGIN
    out_report := in_report;
    out_disabled_fields := ARRAY[]::text[];
    out_disabled_params := ARRAY[]::text[];

    IF in_options IS NULL OR jsonb_typeof(in_options) <> 'object' OR in_options = '{}'::jsonb THEN
        RETURN;
    END IF;

    FOR v_f IN SELECT value FROM jsonb_array_elements(coalesce(in_report.public_fields, '[]'::jsonb))
    LOOP
        v_name := coalesce(v_f->>'dataPath', v_f->>'path', v_f->>'field');
        IF a_skd_is_enabled_by_options(v_f, in_options) THEN
            v_pub := v_pub || jsonb_build_array(v_f);
        ELSE
            IF v_name IS NOT NULL AND NOT (v_name = ANY(out_disabled_fields)) THEN
                out_disabled_fields := array_append(out_disabled_fields, v_name);
            END IF;
            IF v_name IS NOT NULL AND NOT (v_hidden ? v_name) THEN
                v_hidden := v_hidden || jsonb_build_array(v_name);
            END IF;
        END IF;
    END LOOP;

    FOR v_p IN SELECT value FROM jsonb_array_elements(coalesce(in_report.parameters, '[]'::jsonb))
    LOOP
        v_name := v_p->>'name';
        IF a_skd_is_enabled_by_options(v_p, in_options) THEN
            v_params := v_params || jsonb_build_array(v_p);
        ELSE
            IF v_name IS NOT NULL AND NOT (v_name = ANY(out_disabled_params)) THEN
                out_disabled_params := array_append(out_disabled_params, v_name);
            END IF;
        END IF;
    END LOOP;

    out_report.public_fields := v_pub;
    out_report.hidden_fields := v_hidden;
    out_report.parameters := v_params;
END;
$$;
REVOKE ALL ON FUNCTION a_skd_apply_functional_options_to_report(a_skd_report_map, jsonb) FROM PUBLIC, r1_runtime;

CREATE OR REPLACE FUNCTION a_skd_sanitize_variant_for_functional_options(
    in_variant jsonb,
    in_public_fields jsonb,
    in_parameters jsonb,
    in_options jsonb,
    in_add_hidden boolean DEFAULT false,
    OUT out_variant jsonb,
    OUT out_diags jsonb
)
LANGUAGE plpgsql IMMUTABLE AS
$$
DECLARE
    v_arr jsonb;
    v_obj jsonb;
    v_elem jsonb;
    v_k text;
    v_v jsonb;
    v_opt text;
    v_opt2 text;
    v_sub_f jsonb;
    v_sub_d jsonb;
    v_rule_fields jsonb;
    v_rule_flt jsonb;
    v_ref_f text;
    v_res_disabled boolean;
    v_hidden jsonb;
    v_f jsonb;
    v_fname text;
    v_orig_len integer;
BEGIN
    out_variant := coalesce(in_variant, '{}'::jsonb);
    out_diags := '[]'::jsonb;
    IF in_variant IS NULL OR jsonb_typeof(in_variant) <> 'object'
       OR in_options IS NULL OR jsonb_typeof(in_options) <> 'object' OR in_options = '{}'::jsonb THEN
        RETURN;
    END IF;

    -- parameters
    IF jsonb_typeof(out_variant->'parameters') = 'object' THEN
        v_obj := '{}'::jsonb;
        FOR v_k, v_v IN SELECT * FROM jsonb_each(out_variant->'parameters')
        LOOP
            v_opt := a_skd_param_disabled_option(v_k, in_parameters, in_options);
            IF v_opt IS NOT NULL THEN
                out_diags := out_diags || jsonb_build_array(jsonb_build_object(
                    'code', 'functional_option_disabled',
                    'severity', 'info',
                    'functionalOption', v_opt,
                    'paramName', v_k,
                    'message', format('Parameter %s was excluded because functional option %s is disabled.', v_k, v_opt)
                ));
                CONTINUE;
            END IF;
            v_obj := v_obj || jsonb_build_object(v_k, v_v);
        END LOOP;
        out_variant := jsonb_set(out_variant, '{parameters}', v_obj);
    END IF;

    -- selection
    IF jsonb_typeof(out_variant->'selection') = 'array' THEN
        v_orig_len := jsonb_array_length(out_variant->'selection');
        v_arr := '[]'::jsonb;
        FOR v_fname IN SELECT value FROM jsonb_array_elements_text(out_variant->'selection')
        LOOP
            v_opt := a_skd_field_disabled_option(v_fname, in_public_fields, in_options);
            IF v_opt IS NOT NULL THEN
                out_diags := out_diags || jsonb_build_array(jsonb_build_object(
                    'code', 'functional_option_disabled',
                    'severity', 'info',
                    'functionalOption', v_opt,
                    'field', v_fname,
                    'message', format('Selected field %s was excluded because functional option %s is disabled.', v_fname, v_opt)
                ));
                CONTINUE;
            END IF;
            v_arr := v_arr || jsonb_build_array(v_fname);
        END LOOP;
        IF NOT in_add_hidden AND v_orig_len > 0 AND jsonb_array_length(v_arr) = 0 THEN
            out_variant := out_variant - 'selection';
        ELSE
            out_variant := jsonb_set(out_variant, '{selection}', v_arr);
        END IF;
    END IF;

    -- groupFields
    IF jsonb_typeof(out_variant->'groupFields') = 'array' THEN
        v_arr := '[]'::jsonb;
        FOR v_fname IN SELECT value FROM jsonb_array_elements_text(out_variant->'groupFields')
        LOOP
            v_opt := a_skd_field_disabled_option(v_fname, in_public_fields, in_options);
            IF v_opt IS NOT NULL THEN
                out_diags := out_diags || jsonb_build_array(jsonb_build_object(
                    'code', 'functional_option_disabled',
                    'severity', 'info',
                    'functionalOption', v_opt,
                    'field', v_fname,
                    'message', format('Group field %s was excluded because functional option %s is disabled.', v_fname, v_opt)
                ));
                CONTINUE;
            END IF;
            v_arr := v_arr || jsonb_build_array(v_fname);
        END LOOP;
        out_variant := jsonb_set(out_variant, '{groupFields}', v_arr);
    END IF;

    -- groupTypes
    IF jsonb_typeof(out_variant->'groupTypes') = 'object' THEN
        v_obj := '{}'::jsonb;
        FOR v_k, v_v IN SELECT * FROM jsonb_each(out_variant->'groupTypes')
        LOOP
            v_opt := a_skd_field_disabled_option(v_k, in_public_fields, in_options);
            IF v_opt IS NOT NULL THEN
                out_diags := out_diags || jsonb_build_array(jsonb_build_object(
                    'code', 'functional_option_disabled',
                    'severity', 'info',
                    'functionalOption', v_opt,
                    'field', v_k,
                    'message', format('Group type for %s was excluded because functional option %s is disabled.', v_k, v_opt)
                ));
                CONTINUE;
            END IF;
            v_obj := v_obj || jsonb_build_object(v_k, v_v);
        END LOOP;
        out_variant := jsonb_set(out_variant, '{groupTypes}', v_obj);
    END IF;

    -- order
    IF jsonb_typeof(out_variant->'order') = 'array' THEN
        v_arr := '[]'::jsonb;
        FOR v_elem IN SELECT value FROM jsonb_array_elements(out_variant->'order')
        LOOP
            v_fname := v_elem->>'field';
            v_opt := a_skd_field_disabled_option(v_fname, in_public_fields, in_options);
            IF v_opt IS NOT NULL THEN
                out_diags := out_diags || jsonb_build_array(jsonb_build_object(
                    'code', 'functional_option_disabled',
                    'severity', 'info',
                    'functionalOption', v_opt,
                    'field', v_fname,
                    'message', format('Order field %s was excluded because functional option %s is disabled.', v_fname, v_opt)
                ));
                CONTINUE;
            END IF;
            v_arr := v_arr || jsonb_build_array(v_elem);
        END LOOP;
        out_variant := jsonb_set(out_variant, '{order}', v_arr);
    END IF;

    -- pivot
    IF jsonb_typeof(out_variant->'pivot') = 'object' THEN
        v_opt := a_skd_field_disabled_option(out_variant->'pivot'->>'rowField', in_public_fields, in_options);
        v_opt2 := a_skd_field_disabled_option(out_variant->'pivot'->>'colField', in_public_fields, in_options);
        IF v_opt IS NOT NULL OR v_opt2 IS NOT NULL THEN
            out_diags := out_diags || jsonb_build_array(jsonb_build_object(
                'code', 'functional_option_disabled',
                'severity', 'info',
                'functionalOption', coalesce(v_opt, v_opt2),
                'message', format('Pivot cleared because functional option %s is disabled.', coalesce(v_opt, v_opt2))
            ));
            out_variant := jsonb_set(out_variant, '{pivot}', 'null'::jsonb);
        END IF;
    END IF;

    -- filter
    IF jsonb_typeof(out_variant->'filter') = 'array' THEN
        SELECT r.out_filters, r.out_diags INTO v_sub_f, v_sub_d
          FROM a_skd_strip_disabled_filters(out_variant->'filter', in_public_fields, in_parameters, in_options) r;
        out_diags := out_diags || coalesce(v_sub_d, '[]'::jsonb);
        out_variant := jsonb_set(out_variant, '{filter}', v_sub_f);
    END IF;

    -- groupFilters
    IF jsonb_typeof(out_variant->'groupFilters') = 'array' THEN
        v_arr := '[]'::jsonb;
        FOR v_elem IN SELECT value FROM jsonb_array_elements(out_variant->'groupFilters')
        LOOP
            v_opt := a_skd_field_disabled_option(v_elem->>'groupField', in_public_fields, in_options);
            IF v_opt IS NULL THEN
                v_opt := a_skd_field_disabled_option(v_elem->>'field', in_public_fields, in_options);
            END IF;
            IF v_opt IS NOT NULL THEN
                out_diags := out_diags || jsonb_build_array(jsonb_build_object(
                    'code', 'functional_option_disabled',
                    'severity', 'info',
                    'functionalOption', v_opt,
                    'field', coalesce(v_elem->>'groupField', v_elem->>'field'),
                    'message', format('Group filter was excluded because functional option %s is disabled.', v_opt)
                ));
                CONTINUE;
            END IF;
            v_arr := v_arr || jsonb_build_array(v_elem);
        END LOOP;
        out_variant := jsonb_set(out_variant, '{groupFilters}', v_arr);
    END IF;

    -- appearance
    IF jsonb_typeof(out_variant->'appearance') = 'array' THEN
        v_arr := '[]'::jsonb;
        FOR v_elem IN SELECT value FROM jsonb_array_elements(out_variant->'appearance')
        LOOP
            v_rule_fields := '[]'::jsonb;
            v_orig_len := CASE WHEN jsonb_typeof(v_elem->'fields') = 'array' THEN jsonb_array_length(v_elem->'fields') ELSE 0 END;
            IF jsonb_typeof(v_elem->'fields') = 'array' THEN
                FOR v_fname IN SELECT value FROM jsonb_array_elements_text(v_elem->'fields')
                LOOP
                    v_opt := a_skd_field_disabled_option(v_fname, in_public_fields, in_options);
                    IF v_opt IS NOT NULL THEN
                        out_diags := out_diags || jsonb_build_array(jsonb_build_object(
                            'code', 'functional_option_disabled',
                            'severity', 'info',
                            'functionalOption', v_opt,
                            'field', v_fname,
                            'message', format('Appearance field %s was excluded because functional option %s is disabled.', v_fname, v_opt)
                        ));
                        CONTINUE;
                    END IF;
                    v_rule_fields := v_rule_fields || jsonb_build_array(v_fname);
                END LOOP;
            END IF;
            v_rule_flt := coalesce(v_elem->'filter', '[]'::jsonb);
            IF jsonb_typeof(v_rule_flt) = 'array' THEN
                SELECT r.out_filters, r.out_diags INTO v_sub_f, v_sub_d
                  FROM a_skd_strip_disabled_filters(v_rule_flt, in_public_fields, in_parameters, in_options) r;
                out_diags := out_diags || coalesce(v_sub_d, '[]'::jsonb);
                v_rule_flt := v_sub_f;
            END IF;
            IF v_orig_len = 0 OR jsonb_array_length(v_rule_fields) > 0 THEN
                v_arr := v_arr || jsonb_build_array(
                    v_elem || jsonb_build_object('fields', v_rule_fields, 'filter', v_rule_flt)
                );
            END IF;
        END LOOP;
        out_variant := jsonb_set(out_variant, '{appearance}', v_arr);
    END IF;

    -- resources
    IF jsonb_typeof(out_variant->'resources') = 'array' THEN
        v_arr := '[]'::jsonb;
        FOR v_elem IN SELECT value FROM jsonb_array_elements(out_variant->'resources')
        LOOP
            v_fname := CASE WHEN jsonb_typeof(v_elem) = 'string' THEN v_elem #>> '{}' ELSE coalesce(v_elem->>'dataPath', v_elem->>'name') END;
            v_opt := a_skd_field_disabled_option(v_fname, in_public_fields, in_options);
            v_res_disabled := (v_opt IS NOT NULL);
            IF NOT v_res_disabled AND jsonb_typeof(v_elem) = 'object' AND jsonb_typeof(v_elem->'ast') = 'object' THEN
                FOREACH v_ref_f IN ARRAY a_skd_ast_field_paths(v_elem->'ast')
                LOOP
                    v_opt := a_skd_field_disabled_option(v_ref_f, in_public_fields, in_options);
                    IF v_opt IS NOT NULL THEN
                        v_res_disabled := true;
                        EXIT;
                    END IF;
                END LOOP;
            END IF;
            IF v_res_disabled THEN
                out_diags := out_diags || jsonb_build_array(jsonb_build_object(
                    'code', 'functional_option_disabled',
                    'severity', 'info',
                    'functionalOption', v_opt,
                    'field', v_fname,
                    'message', format('Resource %s was excluded because functional option %s is disabled.', v_fname, v_opt)
                ));
                CONTINUE;
            END IF;
            v_arr := v_arr || jsonb_build_array(v_elem);
        END LOOP;
        out_variant := jsonb_set(out_variant, '{resources}', v_arr);
    END IF;

    -- chartConfig
    IF jsonb_typeof(out_variant->'chartConfig') = 'object' THEN
        v_opt := a_skd_field_disabled_option(out_variant->'chartConfig'->>'pointField', in_public_fields, in_options);
        IF v_opt IS NOT NULL THEN
            out_variant := out_variant - 'chartConfig';
        ELSE
            IF a_skd_field_disabled_option(out_variant->'chartConfig'->>'seriesField', in_public_fields, in_options) IS NOT NULL THEN
                out_variant := jsonb_set(out_variant, '{chartConfig,seriesField}', 'null'::jsonb);
            END IF;
            IF jsonb_typeof(out_variant->'chartConfig'->'valueFields') = 'array' THEN
                v_arr := '[]'::jsonb;
                FOR v_fname IN SELECT value FROM jsonb_array_elements_text(out_variant->'chartConfig'->'valueFields')
                LOOP
                    IF a_skd_field_disabled_option(v_fname, in_public_fields, in_options) IS NULL THEN
                        v_arr := v_arr || jsonb_build_array(v_fname);
                    END IF;
                END LOOP;
                out_variant := jsonb_set(out_variant, '{chartConfig,valueFields}', v_arr);
            END IF;
        END IF;
    END IF;

    -- Append disabled fields to hiddenFields when sanitizing a full variant
    IF in_add_hidden THEN
        v_hidden := coalesce(out_variant->'hiddenFields', '[]'::jsonb);
        FOR v_f IN SELECT value FROM jsonb_array_elements(coalesce(in_public_fields, '[]'::jsonb))
        LOOP
            IF NOT a_skd_is_enabled_by_options(v_f, in_options) THEN
                v_fname := coalesce(v_f->>'dataPath', v_f->>'path', v_f->>'field');
                IF v_fname IS NOT NULL AND NOT (v_hidden ? v_fname) THEN
                    v_hidden := v_hidden || jsonb_build_array(v_fname);
                END IF;
            END IF;
        END LOOP;
        out_variant := out_variant || jsonb_build_object('hiddenFields', v_hidden);
    END IF;
END;
$$;
REVOKE ALL ON FUNCTION a_skd_sanitize_variant_for_functional_options(jsonb, jsonb, jsonb, jsonb, boolean) FROM PUBLIC, r1_runtime;

DROP FUNCTION IF EXISTS a_skd_expand_ref_children(a_skd_report_map, jsonb) CASCADE;
DROP FUNCTION IF EXISTS a_skd_expand_ref_children(a_skd_report_map, jsonb, jsonb) CASCADE;
CREATE OR REPLACE FUNCTION a_skd_expand_ref_children(
    in_refs text[],
    in_report a_skd_report_map,
    in_path_ids jsonb,
    in_functional_options jsonb DEFAULT '{}'::jsonb,
    OUT out_children jsonb,
    OUT out_error text
)
LANGUAGE plpgsql STABLE AS
$$
DECLARE
    c_max_depth CONSTANT integer := 6;
    v_len integer;
    v_hidden text[];
    v_root_id integer;
    v_root jsonb;
    v_parent_path text;
    v_parent_title text;
    v_target_table_id text;
    v_target_t_typ text;
    v_target_typ text;
    v_target_ref_fam boolean;
    v_target_ref_cnt integer;
    v_root_restr jsonb;
    v_dot record;
    v_schema text := current_schema();
    v_rec record;
    v_child_is_union boolean;
    v_child_is_embedded boolean;
    v_child_target_id text;
    v_child_expandable boolean;
    v_child_t_typ text;
    v_child_typ text;
    v_child_ref_fam boolean;
    v_child_ref_cnt integer;
    v_fo_opt text;
    v_child_path text;
BEGIN
    out_children := '[]'::jsonb;
    IF in_path_ids IS NULL OR jsonb_typeof(in_path_ids) <> 'array' OR jsonb_array_length(in_path_ids) < 1 THEN
        out_error := 'pathIds must be a non-empty integer array.';
        RETURN;
    END IF;
    v_len := jsonb_array_length(in_path_ids);
    IF v_len >= c_max_depth THEN
        out_children := '[]'::jsonb;
        RETURN;
    END IF;

    SELECT coalesce(array_agg(x), ARRAY[]::text[]) INTO v_hidden
      FROM jsonb_array_elements_text(coalesce(in_report.hidden_fields, '[]'::jsonb)) x;

    IF to_regclass(format('%I.a_type_map', v_schema)) IS NULL
       OR to_regclass(format('%I.a_type_field_map', v_schema)) IS NULL THEN
        out_error := 'Metadata catalog tables are unavailable.';
        RETURN;
    END IF;

    IF v_len = 1 THEN
        IF NOT pg_input_is_valid(in_path_ids->>0, 'integer') THEN
            out_error := 'Root field id must be an integer.';
            RETURN;
        END IF;
        v_root_id := (in_path_ids->>0)::integer;
        SELECT pf INTO v_root
          FROM jsonb_array_elements(coalesce(in_report.public_fields, '[]'::jsonb)) WITH ORDINALITY AS t(pf, ord)
         WHERE coalesce(CASE WHEN pg_input_is_valid(pf->>'logicalId', 'integer') THEN (pf->>'logicalId')::integer ELSE NULL END, ord::integer) = v_root_id
         LIMIT 1;
        IF v_root IS NULL THEN
            out_error := format('Unknown root field id: %s', v_root_id);
            RETURN;
        END IF;
        v_parent_path := coalesce(v_root->>'dataPath', v_root->>'path', v_root->>'field');
        v_parent_title := coalesce(nullif(v_root->>'title', ''), a_skd_human_field_title(v_parent_path));
        v_root_restr := v_root->'restrictions';
        IF v_parent_path = ANY(v_hidden) OR coalesce((v_root->>'isHiddenKey')::boolean, false) THEN
            out_error := format('Field %s is hidden.', v_parent_path);
            RETURN;
        END IF;
        v_fo_opt := a_skd_disabled_option_name(v_root, in_functional_options);
        IF v_fo_opt IS NOT NULL THEN
            out_error := format('Field %s is disabled by functional option %s.', v_parent_path, v_fo_opt);
            RETURN;
        END IF;
        IF coalesce((v_root->>'isUnion')::boolean, false)
           OR coalesce(v_root->>'valueRole', '') IN ('attr_ref_union', 'attr_scalar_ref_union') THEN
            out_error := format('Field path cannot traverse through a union field (%s).', v_parent_path);
            RETURN;
        END IF;
        IF coalesce((v_root->>'isEmbedded')::boolean, false)
           OR coalesce(v_root->>'valueRole', '') = 'attr_memory' THEN
            out_error := format('Embedded object traversal is not supported (%s).', v_parent_path);
            RETURN;
        END IF;
        v_target_table_id := nullif(btrim(coalesce(v_root->>'valueTypeHexId', '')), '');
        IF v_target_table_id IS NULL THEN
            out_error := format('Field %s is not an expandable reference.', v_parent_path);
            RETURN;
        END IF;
        EXECUTE format(
            'SELECT id, t_typ::text, typ::text, coalesce(reference_family, false), coalesce(cardinality(reference_type_ids), 0)
               FROM %I.a_type_map
              WHERE id = ANY($2) AND (id = $1 OR (length($1) = 4 AND id = ''1'' || $1))
              ORDER BY (t_typ = ''t'') DESC
              LIMIT 1',
            v_schema
        ) INTO v_target_table_id, v_target_t_typ, v_target_typ, v_target_ref_fam, v_target_ref_cnt
          USING v_target_table_id, in_refs;
        IF v_target_table_id IS NULL THEN
            out_error := format('Reference target type for %s was not found.', v_parent_path);
            RETURN;
        END IF;
        IF v_target_t_typ = 'u' OR v_target_typ IN ('md_ref_union', 'md_scalar_ref_union') OR v_target_ref_fam OR v_target_ref_cnt > 1 THEN
            out_error := format('Field path cannot traverse through a union field (%s).', v_parent_path);
            RETURN;
        END IF;
        IF v_target_t_typ <> 't' THEN
            out_error := format('Reference target for %s is not a persistent table.', v_parent_path);
            RETURN;
        END IF;
    ELSE
        SELECT * INTO v_dot FROM a_skd_resolve_dot_path(in_refs, in_report.public_fields, v_hidden, in_path_ids);
        IF v_dot.out_error IS NOT NULL THEN
            out_error := v_dot.out_error;
            RETURN;
        END IF;
        IF v_dot.out_is_union THEN
            out_error := format('Field path cannot traverse through a union field (%s).', v_dot.out_data_path);
            RETURN;
        END IF;
        IF v_dot.out_is_embedded THEN
            out_error := format('Embedded object traversal is not supported (%s).', v_dot.out_data_path);
            RETURN;
        END IF;
        IF NOT v_dot.out_expandable OR v_dot.out_target_table_id IS NULL THEN
            out_error := format('Field %s is not an expandable reference.', v_dot.out_data_path);
            RETURN;
        END IF;
        v_root_id := (in_path_ids->>0)::integer;
        v_parent_path := v_dot.out_data_path;
        v_parent_title := v_dot.out_title;
        v_target_table_id := v_dot.out_target_table_id;
        v_root_restr := v_dot.out_restrictions;
        v_fo_opt := a_skd_field_disabled_option(v_parent_path, in_report.public_fields, in_functional_options);
        IF v_fo_opt IS NOT NULL THEN
            out_error := format('Field %s is disabled by functional option %s.', v_parent_path, v_fo_opt);
            RETURN;
        END IF;
    END IF;

    FOR v_rec IN EXECUTE format(
        'SELECT field_id, field_name, field_typ::text AS field_typ, field_type_id,
                field_type_t_typ::text AS ft_t_typ, field_type_typ::text AS ft_typ,
                field_type_name, attnum
           FROM %I.a_type_field_map
          WHERE owner_id = $1
            AND field_typ::text <> ''t'' AND field_type_typ::text <> ''md_blob''
            AND field_id NOT IN (''-16'', ''-17'', ''-15'')
          ORDER BY attnum, field_name',
        v_schema
    ) USING v_target_table_id LOOP
        IF NOT pg_input_is_valid(v_rec.field_id, 'integer') THEN CONTINUE; END IF;
        v_child_is_union := (v_rec.ft_t_typ = 'u' OR v_rec.ft_typ IN ('md_ref_union', 'md_scalar_ref_union'));
        v_child_is_embedded := (v_rec.ft_t_typ IN ('c', 's') OR v_rec.ft_typ = 'md_memory_object');
        v_child_target_id := NULL;
        v_child_expandable := false;

        IF NOT v_child_is_union AND NOT v_child_is_embedded AND v_rec.ft_t_typ IN ('f', 't') THEN
            EXECUTE format(
                'SELECT id, t_typ::text, typ::text, coalesce(reference_family, false), coalesce(cardinality(reference_type_ids), 0)
                   FROM %I.a_type_map
                  WHERE id = ANY($2) AND (id = $1 OR (length($1) = 4 AND id = ''1'' || $1))
                  ORDER BY (t_typ = ''t'') DESC
                  LIMIT 1',
                v_schema
            ) INTO v_child_target_id, v_child_t_typ, v_child_typ, v_child_ref_fam, v_child_ref_cnt
              USING v_rec.field_type_id, in_refs;
            IF v_child_target_id IS NULL THEN CONTINUE; END IF;
            IF v_child_t_typ = 't'
               AND NOT v_child_ref_fam AND v_child_ref_cnt <= 1
               AND v_child_typ NOT IN ('md_ref_union', 'md_scalar_ref_union', 'md_memory_object') THEN
                v_child_expandable := (v_len + 1 < c_max_depth);
            ELSIF v_child_t_typ = 'u' OR v_child_ref_fam OR v_child_ref_cnt > 1 THEN
                v_child_is_union := true;
                v_child_target_id := NULL;
            ELSE
                v_child_target_id := NULL;
            END IF;
        END IF;

        v_child_path := v_parent_path || '.' || v_rec.field_name;
        IF v_child_path = ANY(v_hidden) THEN CONTINUE; END IF;
        IF a_skd_field_disabled_option(v_child_path, in_report.public_fields, in_functional_options) IS NOT NULL THEN
            CONTINUE;
        END IF;

        out_children := out_children || jsonb_build_array(jsonb_build_object(
            'logicalId', v_root_id,
            'pathIds', in_path_ids || jsonb_build_array(v_rec.field_id::integer),
            'field', v_child_path,
            'dataPath', v_child_path,
            'title', v_parent_title || ' · ' || a_skd_human_field_title(v_rec.field_name),
            'shortTitle', a_skd_human_field_title(v_rec.field_name),
            'valueType', coalesce(v_rec.field_type_name, v_rec.ft_typ, 'string'),
            'scalarKind', a_skd_map_pg_type_to_scalar_kind(v_rec.ft_t_typ, v_rec.ft_typ),
            'ordinal', v_rec.attnum,
            'origin', NULL,
            'role', NULL,
            'valueTypeHexId', v_child_target_id,
            'isUnion', v_child_is_union,
            'isEmbedded', v_child_is_embedded,
            'expandable', v_child_expandable,
            'restrictions', coalesce(v_root_restr, '{}'::jsonb)
        ));
    END LOOP;
END;
$$;
REVOKE ALL ON FUNCTION a_skd_expand_ref_children(text[], a_skd_report_map, jsonb, jsonb) FROM PUBLIC, r1_runtime;

CREATE OR REPLACE FUNCTION a_skd_collect_filter_dot_paths(in_filters jsonb)
RETURNS text[]
LANGUAGE plpgsql IMMUTABLE AS
$$
DECLARE
    v_out text[] := ARRAY[]::text[];
    v_f jsonb;
    v_field text;
BEGIN
    IF in_filters IS NULL OR jsonb_typeof(in_filters) <> 'array' THEN
        RETURN v_out;
    END IF;
    FOR v_f IN SELECT value FROM jsonb_array_elements(in_filters)
    LOOP
        IF jsonb_typeof(v_f) <> 'object' THEN CONTINUE; END IF;
        IF v_f->>'kind' = 'group' THEN
            v_out := v_out || a_skd_collect_filter_dot_paths(v_f->'items');
        ELSE
            v_field := btrim(coalesce(v_f->>'field', ''));
            IF strpos(v_field, '.') > 0 THEN v_out := array_append(v_out, v_field); END IF;
            v_field := btrim(coalesce(v_f->>'rightField', ''));
            IF strpos(v_field, '.') > 0 THEN v_out := array_append(v_out, v_field); END IF;
            v_field := btrim(coalesce(v_f->>'groupField', ''));
            IF strpos(v_field, '.') > 0 THEN v_out := array_append(v_out, v_field); END IF;
        END IF;
    END LOOP;
    RETURN v_out;
END;
$$;
REVOKE ALL ON FUNCTION a_skd_collect_filter_dot_paths(jsonb) FROM PUBLIC, r1_runtime;

CREATE OR REPLACE FUNCTION a_skd_collect_active_dot_paths(
    in_variant jsonb,
    in_extra_filters jsonb DEFAULT '[]'::jsonb,
    in_extra_field text DEFAULT NULL
) RETURNS text[]
LANGUAGE plpgsql IMMUTABLE AS
$$
DECLARE
    v_raw text[] := ARRAY[]::text[];
    v_s text;
    v_obj jsonb;
    v_dedup text[];
BEGIN
    IF in_extra_field IS NOT NULL AND strpos(in_extra_field, '.') > 0 THEN
        v_raw := array_append(v_raw, btrim(in_extra_field));
    END IF;
    IF jsonb_typeof(in_variant) = 'object' THEN
        IF jsonb_typeof(in_variant->'selection') = 'array' THEN
            FOR v_s IN SELECT jsonb_array_elements_text(in_variant->'selection') LOOP
                IF strpos(v_s, '.') > 0 THEN v_raw := array_append(v_raw, btrim(v_s)); END IF;
            END LOOP;
        END IF;
        IF jsonb_typeof(in_variant->'groupFields') = 'array' THEN
            FOR v_s IN SELECT jsonb_array_elements_text(in_variant->'groupFields') LOOP
                IF strpos(v_s, '.') > 0 THEN v_raw := array_append(v_raw, btrim(v_s)); END IF;
            END LOOP;
        END IF;
        IF jsonb_typeof(in_variant->'pivot') = 'object' THEN
            v_s := btrim(coalesce(in_variant->'pivot'->>'rowField', ''));
            IF strpos(v_s, '.') > 0 THEN v_raw := array_append(v_raw, v_s); END IF;
            v_s := btrim(coalesce(in_variant->'pivot'->>'colField', ''));
            IF strpos(v_s, '.') > 0 THEN v_raw := array_append(v_raw, v_s); END IF;
        END IF;
        IF jsonb_typeof(in_variant->'order') = 'array' THEN
            FOR v_obj IN SELECT value FROM jsonb_array_elements(in_variant->'order') LOOP
                v_s := btrim(coalesce(v_obj->>'field', ''));
                IF strpos(v_s, '.') > 0 THEN v_raw := array_append(v_raw, v_s); END IF;
            END LOOP;
        END IF;
        v_raw := v_raw || a_skd_collect_filter_dot_paths(in_variant->'filter');
        v_raw := v_raw || a_skd_collect_filter_dot_paths(in_variant->'groupFilters');
        IF jsonb_typeof(in_variant->'appearance') = 'array' THEN
            FOR v_obj IN SELECT value FROM jsonb_array_elements(in_variant->'appearance') LOOP
                IF jsonb_typeof(v_obj->'fields') = 'array' THEN
                    FOR v_s IN SELECT jsonb_array_elements_text(v_obj->'fields') LOOP
                        IF strpos(v_s, '.') > 0 THEN v_raw := array_append(v_raw, btrim(v_s)); END IF;
                    END LOOP;
                END IF;
                v_raw := v_raw || a_skd_collect_filter_dot_paths(v_obj->'filter');
            END LOOP;
        END IF;
    END IF;
    v_raw := v_raw || a_skd_collect_filter_dot_paths(in_extra_filters);

    SELECT coalesce(array_agg(DISTINCT x ORDER BY x), ARRAY[]::text[]) INTO v_dedup
      FROM unnest(v_raw) AS x
     WHERE coalesce(x, '') <> '';
    RETURN v_dedup;
END;
$$;
REVOKE ALL ON FUNCTION a_skd_collect_active_dot_paths(jsonb, jsonb, text) FROM PUBLIC, r1_runtime;

DROP FUNCTION IF EXISTS a_skd_build_deref_query(text, a_skd_report_map, text[]);
CREATE OR REPLACE FUNCTION a_skd_build_deref_query(
    in_refs text[],
    in_base_sql text,
    in_report a_skd_report_map,
    in_dot_paths text[],
    OUT out_sql text,
    OUT out_extra_public_fields jsonb,
    OUT out_join_plan jsonb,
    OUT out_error text
)
LANGUAGE plpgsql STABLE AS
$$
DECLARE
    v_hidden text[];
    v_path text;
    v_res record;
    v_prefix_aliases jsonb := '{}'::jsonb;
    v_join_idx integer := 0;
    v_join_clauses text[] := ARRAY[]::text[];
    v_select_cols text[] := ARRAY[]::text[];
    v_hop jsonb;
    v_pkey text;
    v_parent_pkey text;
    v_left_alias text;
    v_join_alias text;
    v_last_alias text;
    v_clean_base text;
    v_schema text := current_schema();
BEGIN
    out_sql := in_base_sql;
    out_extra_public_fields := '[]'::jsonb;
    out_join_plan := '[]'::jsonb;

    IF in_dot_paths IS NULL OR cardinality(in_dot_paths) = 0 THEN
        RETURN;
    END IF;

    SELECT coalesce(array_agg(x), ARRAY[]::text[]) INTO v_hidden
      FROM jsonb_array_elements_text(coalesce(in_report.hidden_fields, '[]'::jsonb)) x;

    FOREACH v_path IN ARRAY in_dot_paths LOOP
        SELECT * INTO v_res
          FROM a_skd_resolve_dot_path_by_name(in_refs, in_report.public_fields, v_hidden, v_path);
        IF v_res.out_error IS NOT NULL THEN
            out_error := v_res.out_error;
            RETURN;
        END IF;

        v_last_alias := '_skd_b';
        FOR v_hop IN SELECT value FROM jsonb_array_elements(v_res.out_hops) LOOP
            v_pkey := v_hop->>'prefixKey';
            IF NOT (v_prefix_aliases ? v_pkey) THEN
                v_join_idx := v_join_idx + 1;
                v_join_alias := '_skd_j' || v_join_idx::text;
                v_parent_pkey := v_hop->>'parentPrefixKey';
                v_left_alias := CASE WHEN v_parent_pkey IS NULL THEN '_skd_b' ELSE v_prefix_aliases->>v_parent_pkey END;
                v_prefix_aliases := v_prefix_aliases || jsonb_build_object(v_pkey, v_join_alias);
                v_join_clauses := array_append(
                    v_join_clauses,
                    format(
                        'LEFT OUTER JOIN %I.%I AS %I ON %I."ref$" = %I.%I',
                        v_schema, v_hop->>'targetTable', v_join_alias,
                        v_join_alias, v_left_alias, v_hop->>'leftCol'
                    )
                );
                out_join_plan := out_join_plan || jsonb_build_array(jsonb_build_object(
                    'alias', v_join_alias,
                    'leftAlias', v_left_alias,
                    'leftCol', v_hop->>'leftCol',
                    'targetTable', v_hop->>'targetTable',
                    'prefixKey', v_pkey
                ));
            ELSE
                v_join_alias := v_prefix_aliases->>v_pkey;
            END IF;
            v_last_alias := v_join_alias;
        END LOOP;

        v_select_cols := array_append(
            v_select_cols,
            format('%I.%I AS %I', v_last_alias, v_res.out_terminal_col, v_res.out_data_path)
        );

        IF NOT EXISTS (
            SELECT 1 FROM jsonb_array_elements(coalesce(in_report.public_fields, '[]'::jsonb)) pf
             WHERE coalesce(pf->>'dataPath', pf->>'path', pf->>'field') = v_res.out_data_path
        ) THEN
            out_extra_public_fields := out_extra_public_fields || jsonb_build_array(jsonb_build_object(
                'logicalId', (v_res.out_path_ids->>0)::integer,
                'pathIds', v_res.out_path_ids,
                'field', v_res.out_data_path,
                'dataPath', v_res.out_data_path,
                'path', v_res.out_data_path,
                'title', v_res.out_title,
                'scalarKind', v_res.out_scalar_kind,
                'kind', v_res.out_scalar_kind,
                'valueTypeHexId', v_res.out_target_table_id,
                'isUnion', coalesce(v_res.out_is_union, false),
                'isEmbedded', coalesce(v_res.out_is_embedded, false),
                'expandable', coalesce(v_res.out_expandable, false),
                'restrictions', coalesce(v_res.out_restrictions, '{}'::jsonb)
            ));
        END IF;
    END LOOP;

    IF cardinality(v_select_cols) > 0 AND coalesce(btrim(in_base_sql), '') <> '' THEN
        v_clean_base := regexp_replace(btrim(in_base_sql), ';\s*$', '');
        out_sql := format(
            'SELECT _skd_b.*, %s FROM (%s%s) AS _skd_b %s',
            array_to_string(v_select_cols, ', '),
            v_clean_base,
            chr(10),
            array_to_string(v_join_clauses, ' ')
        );
    END IF;
END;
$$;
REVOKE ALL ON FUNCTION a_skd_build_deref_query(text[], text, a_skd_report_map, text[]) FROM PUBLIC, r1_runtime;

DROP FUNCTION IF EXISTS a_explain_rls_skd_query(text, text, jsonb, integer) CASCADE;
CREATE FUNCTION a_explain_rls_skd_query(
    in_sql text,
    in_schema text,
    in_params jsonb,
    in_param_arity integer DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp AS
$$
DECLARE
    v_sql text := pg_catalog.regexp_replace(pg_catalog.btrim(in_sql), ';\s*$', '');
    v_arity integer := coalesce(in_param_arity, 1);
    v_explain_sql text;
    v_lines jsonb := '[]'::jsonb;
    v_line text;
BEGIN
    IF v_sql IS NULL OR v_sql = '' THEN
        RETURN '[]'::jsonb;
    END IF;
    PERFORM pg_catalog.set_config('search_path', pg_catalog.quote_ident(in_schema) || ', pg_catalog', true);
    v_explain_sql := 'EXPLAIN (COSTS OFF) ' || v_sql;
    IF v_arity >= 2 THEN
        FOR v_line IN EXECUTE v_explain_sql USING NULL::uuid, coalesce(in_params, '{}'::jsonb) LOOP
            v_lines := v_lines || pg_catalog.to_jsonb(v_line);
        END LOOP;
    ELSE
        FOR v_line IN EXECUTE v_explain_sql USING coalesce(in_params, '{}'::jsonb) LOOP
            v_lines := v_lines || pg_catalog.to_jsonb(v_line);
        END LOOP;
    END IF;
    RETURN v_lines;
END;
$$;
DO $skd_grant$ BEGIN EXECUTE format('GRANT CREATE ON SCHEMA %I TO r1_runtime', current_schema()); END; $skd_grant$;
ALTER FUNCTION a_explain_rls_skd_query(text, text, jsonb, integer) OWNER TO r1_runtime;
DO $skd_grant$ BEGIN EXECUTE format('REVOKE CREATE ON SCHEMA %I FROM r1_runtime', current_schema()); END; $skd_grant$;
REVOKE ALL ON FUNCTION a_explain_rls_skd_query(text, text, jsonb, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION a_explain_rls_skd_query(text, text, jsonb, integer) TO CURRENT_USER;

-- ---------------------------------------------------------------------------
-- 5b. ID-Only Wire Codec, UserSettings Catalog, Refresh & Custom Variants (Wave 1)
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION a_skd_is_wire_settings(in_raw jsonb)
RETURNS boolean
LANGUAGE sql IMMUTABLE AS
$$
    SELECT in_raw IS NOT NULL
       AND jsonb_typeof(in_raw) = 'object'
       AND coalesce(in_raw->>'version', '') = '1'
       AND jsonb_typeof(in_raw->'items') = 'array';
$$;
REVOKE ALL ON FUNCTION a_skd_is_wire_settings(jsonb) FROM PUBLIC, r1_runtime;

DROP FUNCTION IF EXISTS a_skd_resolve_field_ids(jsonb, jsonb);
CREATE OR REPLACE FUNCTION a_skd_resolve_field_ids(in_refs text[], in_ids jsonb, in_public_fields jsonb)
RETURNS text
LANGUAGE plpgsql STABLE AS
$$
DECLARE
    v_len integer;
    v_first integer;
    v_match text;
    v_dot record;
BEGIN
    IF in_ids IS NULL OR jsonb_typeof(in_ids) <> 'array' THEN
        RETURN NULL;
    END IF;
    v_len := jsonb_array_length(in_ids);
    IF v_len < 1 THEN
        RETURN NULL;
    END IF;
    IF v_len = 1 THEN
        IF NOT pg_input_is_valid(in_ids->>0, 'integer') THEN
            RETURN NULL;
        END IF;
        v_first := (in_ids->>0)::integer;
        SELECT coalesce(pf->>'dataPath', pf->>'path', pf->>'field')
          INTO v_match
          FROM jsonb_array_elements(coalesce(in_public_fields, '[]'::jsonb)) WITH ORDINALITY AS t(pf, ord)
         WHERE coalesce(
                   CASE WHEN pg_input_is_valid(pf->>'logicalId', 'integer') THEN (pf->>'logicalId')::integer ELSE NULL END,
                   ord::integer
               ) = v_first
         LIMIT 1;
        RETURN v_match;
    END IF;
    SELECT coalesce(pf->>'dataPath', pf->>'path', pf->>'field')
      INTO v_match
      FROM jsonb_array_elements(coalesce(in_public_fields, '[]'::jsonb)) AS pf
     WHERE pf->'pathIds' = in_ids
     LIMIT 1;
    IF v_match IS NOT NULL THEN
        RETURN v_match;
    END IF;

    -- Wave 2: Resolve multi-segment numeric ID path via published a_type_map / a_type_field_map
    SELECT * INTO v_dot FROM a_skd_resolve_dot_path(in_refs, in_public_fields, ARRAY[]::text[], in_ids);
    IF v_dot.out_is_union THEN
        RAISE SQLSTATE 'P2001' USING MESSAGE = coalesce(v_dot.out_error, 'Field path cannot traverse through a union field.');
    END IF;
    IF v_dot.out_error IS NULL AND v_dot.out_data_path IS NOT NULL THEN
        RETURN v_dot.out_data_path;
    END IF;
    RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION a_skd_resolve_field_ids(text[], jsonb, jsonb) FROM PUBLIC, r1_runtime;

DROP FUNCTION IF EXISTS a_skd_resolve_resource_ids(jsonb, a_skd_report_map, jsonb);
CREATE OR REPLACE FUNCTION a_skd_resolve_resource_ids(
    in_refs text[],
    in_ids jsonb,
    in_report a_skd_report_map,
    in_base_variant jsonb
) RETURNS text
LANGUAGE plpgsql STABLE AS
$$
DECLARE
    v_direct text;
    v_target integer;
    v_max_id integer := 0;
    v_extra integer := 0;
    v_r jsonb;
    v_rname text;
    v_catalog jsonb;
BEGIN
    v_direct := a_skd_resolve_field_ids(in_refs, in_ids, in_report.public_fields);
    IF v_direct IS NOT NULL THEN
        RETURN v_direct;
    END IF;
    IF in_ids IS NULL OR jsonb_typeof(in_ids) <> 'array' OR jsonb_array_length(in_ids) <> 1 THEN
        RETURN NULL;
    END IF;
    IF NOT pg_input_is_valid(in_ids->>0, 'integer') THEN
        RETURN NULL;
    END IF;
    v_target := (in_ids->>0)::integer;

    SELECT coalesce(max(coalesce(
        CASE WHEN pg_input_is_valid(pf->>'logicalId', 'integer') THEN (pf->>'logicalId')::integer ELSE NULL END,
        ord::integer
    )), 0)
      INTO v_max_id
      FROM jsonb_array_elements(coalesce(in_report.public_fields, '[]'::jsonb)) WITH ORDINALITY AS t(pf, ord);

    SELECT coalesce(jsonb_agg(rule ORDER BY n), '[]'::jsonb) INTO v_catalog FROM (
        SELECT DISTINCT ON (r->>'name') r AS rule, n FROM jsonb_array_elements(
            coalesce(in_base_variant->'resources', '[]'::jsonb) || coalesce(
                (SELECT jsonb_agg(r) FROM jsonb_array_elements(in_report.variants) v
                   CROSS JOIN LATERAL jsonb_array_elements(v->'resources') r), '[]'::jsonb) ||
            coalesce(in_report.default_settings->'resources', '[]'::jsonb)
        ) WITH ORDINALITY a(r, n)
        WHERE NOT (coalesce(in_report.hidden_fields, '[]'::jsonb) || coalesce(in_base_variant->'hiddenFields', '[]'::jsonb)) ? (r->>'name')
        ORDER BY r->>'name', n
    ) cat;

    FOR v_r IN SELECT value FROM jsonb_array_elements(v_catalog)
    LOOP
        v_rname := coalesce(v_r->>'name', v_r->>'dataPath');
        IF NOT EXISTS (
            SELECT 1 FROM jsonb_array_elements(coalesce(in_report.public_fields, '[]'::jsonb)) pf
             WHERE coalesce(pf->>'dataPath', pf->>'path', pf->>'field') = v_rname
        ) THEN
            v_extra := v_extra + 1;
            IF coalesce(
                CASE WHEN pg_input_is_valid(v_r->>'logicalId', 'integer') THEN (v_r->>'logicalId')::integer ELSE NULL END,
                v_max_id + v_extra
            ) = v_target THEN
                RETURN v_rname;
            END IF;
        END IF;
    END LOOP;
    RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION a_skd_resolve_resource_ids(text[], jsonb, a_skd_report_map, jsonb) FROM PUBLIC, r1_runtime;

DROP FUNCTION IF EXISTS a_skd_decode_filter_ids(jsonb, jsonb, text[]) CASCADE;
DROP FUNCTION IF EXISTS a_skd_decode_filter_ids(jsonb, jsonb, text[], jsonb) CASCADE;
CREATE OR REPLACE FUNCTION a_skd_decode_filter_ids(
    in_refs text[],
    in_flt jsonb,
    in_public_fields jsonb,
    in_hidden text[],
    in_functional_options jsonb DEFAULT '{}'::jsonb,
    OUT out_expr jsonb,
    OUT out_diags jsonb
)
LANGUAGE plpgsql STABLE AS
$$
DECLARE
    v_child jsonb;
    v_dec jsonb;
    v_child_diags jsonb;
    v_items jsonb := '[]'::jsonb;
    v_path text;
    v_right_path text;
    v_pub jsonb;
    v_fo_opt text;
BEGIN
    out_expr := NULL;
    out_diags := '[]'::jsonb;
    IF in_flt IS NULL OR jsonb_typeof(in_flt) <> 'object' THEN
        RETURN;
    END IF;
    IF in_flt->>'kind' = 'group' THEN
        FOR v_child IN SELECT value FROM jsonb_array_elements(coalesce(in_flt->'items', '[]'::jsonb))
        LOOP
            SELECT r.out_expr, r.out_diags INTO v_dec, v_child_diags
              FROM a_skd_decode_filter_ids(in_refs, v_child, in_public_fields, in_hidden, in_functional_options) r;
            out_diags := out_diags || coalesce(v_child_diags, '[]'::jsonb);
            IF v_dec IS NOT NULL THEN
                v_items := v_items || jsonb_build_array(v_dec);
            END IF;
        END LOOP;
        out_expr := jsonb_build_object(
            'kind', 'group',
            'logic', CASE WHEN coalesce(in_flt->>'logic', 'and') IN ('and','or','not') THEN in_flt->>'logic' ELSE 'and' END,
            'items', v_items,
            'use', coalesce((in_flt->>'use')::boolean, true)
        );
        IF coalesce(in_flt->>'user_setting_id', '') <> '' THEN
            out_expr := out_expr || jsonb_build_object('userSettingId', in_flt->>'user_setting_id');
        END IF;
        RETURN;
    END IF;

    v_path := a_skd_resolve_field_ids(in_refs, in_flt->'field_ids', in_public_fields);
    IF v_path IS NULL THEN
        out_diags := out_diags || jsonb_build_array(jsonb_build_object(
            'code', 'missing_field',
            'severity', 'warning',
            'message', format('Saved filter field %s is no longer available and was removed.', coalesce((in_flt->'field_ids')::text, '[]')),
            'pathIds', coalesce(in_flt->'field_ids', '[]'::jsonb)
        ));
        RETURN;
    END IF;

    v_fo_opt := a_skd_field_disabled_option(v_path, in_public_fields, in_functional_options);
    IF v_fo_opt IS NOT NULL THEN
        out_diags := out_diags || jsonb_build_array(jsonb_build_object(
            'code', 'functional_option_disabled',
            'severity', 'info',
            'functionalOption', v_fo_opt,
            'field', v_path,
            'message', format('Saved filter on %s was disabled because functional option %s is off.', v_path, v_fo_opt),
            'pathIds', coalesce(in_flt->'field_ids', '[]'::jsonb)
        ));
        RETURN;
    END IF;

    IF in_hidden IS NOT NULL AND v_path = ANY(in_hidden) THEN
        out_diags := out_diags || jsonb_build_array(jsonb_build_object(
            'code', 'missing_field',
            'severity', 'warning',
            'message', format('Saved filter field %s is no longer available and was removed.', coalesce((in_flt->'field_ids')::text, '[]')),
            'pathIds', coalesce(in_flt->'field_ids', '[]'::jsonb)
        ));
        RETURN;
    END IF;

    SELECT pf INTO v_pub
      FROM jsonb_array_elements(coalesce(in_public_fields, '[]'::jsonb)) pf
     WHERE coalesce(pf->>'dataPath', pf->>'path', pf->>'field') = v_path
     LIMIT 1;
    IF v_pub IS NOT NULL AND coalesce((v_pub->'restrictions'->>'condition')::boolean, true) = false THEN
        out_diags := out_diags || jsonb_build_array(jsonb_build_object(
            'code', 'restricted_field',
            'severity', 'warning',
            'message', format('Filtering on %s is restricted; saved condition was disabled.', v_path),
            'pathIds', coalesce(in_flt->'field_ids', '[]'::jsonb)
        ));
        RETURN;
    END IF;

    out_expr := jsonb_build_object(
        'kind', 'cond',
        'field', v_path,
        'fieldIds', in_flt->'field_ids',
        'op', coalesce(nullif(btrim(in_flt->>'op'), ''), 'eq'),
        'use', coalesce((in_flt->>'use')::boolean, true)
    );
    IF in_flt ? 'value' THEN
        out_expr := out_expr || jsonb_build_object('value', in_flt->'value');
    END IF;
    IF in_flt ? 'right_field_ids' THEN
        v_right_path := a_skd_resolve_field_ids(in_refs, in_flt->'right_field_ids', in_public_fields);
        IF v_right_path IS NOT NULL THEN
            v_fo_opt := a_skd_field_disabled_option(v_right_path, in_public_fields, in_functional_options);
            IF v_fo_opt IS NOT NULL THEN
                out_expr := NULL;
                out_diags := out_diags || jsonb_build_array(jsonb_build_object(
                    'code', 'functional_option_disabled',
                    'severity', 'info',
                    'functionalOption', v_fo_opt,
                    'field', v_right_path,
                    'message', format('Saved filter right field %s was disabled because functional option %s is off.', v_right_path, v_fo_opt),
                    'pathIds', coalesce(in_flt->'right_field_ids', '[]'::jsonb)
                ));
                RETURN;
            END IF;
            out_expr := out_expr || jsonb_build_object('rightField', v_right_path, 'rightFieldIds', in_flt->'right_field_ids');
        END IF;
    END IF;
    IF coalesce(in_flt->>'user_setting_id', '') <> '' THEN
        out_expr := out_expr || jsonb_build_object('userSettingId', in_flt->>'user_setting_id');
    END IF;
END;
$$;
REVOKE ALL ON FUNCTION a_skd_decode_filter_ids(text[], jsonb, jsonb, text[], jsonb) FROM PUBLIC, r1_runtime;

CREATE OR REPLACE FUNCTION a_skd_extract_filter_user_settings(
    in_filters jsonb,
    in_public_fields jsonb
) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE AS
$$
DECLARE
    v_out jsonb := '[]'::jsonb;
    v_f jsonb;
    v_vm text;
    v_eff_vm text;
    v_pub jsonb;
    v_lid integer;
    v_fids jsonb;
    v_fname text;
BEGIN
    IF in_filters IS NULL OR jsonb_typeof(in_filters) <> 'array' THEN
        RETURN v_out;
    END IF;
    FOR v_f IN SELECT value FROM jsonb_array_elements(in_filters)
    LOOP
        IF jsonb_typeof(v_f) <> 'object' THEN CONTINUE; END IF;
        v_vm := lower(coalesce(nullif(v_f->>'viewMode', ''), 'normal'));
        IF v_vm = 'inaccessible' THEN
            CONTINUE;
        END IF;
        v_eff_vm := CASE WHEN v_vm = 'quick_access' THEN 'quick_access' ELSE 'normal' END;
        IF coalesce(v_f->>'userSettingId', '') <> '' THEN
            IF v_f->>'kind' = 'group' THEN
                v_out := v_out || jsonb_build_array(jsonb_build_object(
                    'userSettingId', v_f->>'userSettingId',
                    'kind', 'filter_group',
                    'presentation', coalesce(nullif(v_f->>'userSettingPresentation', ''), 'Filter group'),
                    'viewMode', v_vm,
                    'effectiveViewMode', v_eff_vm,
                    'state', coalesce(nullif(v_f->>'state', ''), 'enabled'),
                    'use', coalesce((v_f->>'use')::boolean, true),
                    'payload', v_f
                ));
            ELSE
                v_fname := v_f->>'field';
                SELECT pf, coalesce(CASE WHEN pg_input_is_valid(pf->>'logicalId', 'integer') THEN (pf->>'logicalId')::integer ELSE NULL END, ord::integer)
                  INTO v_pub, v_lid
                  FROM jsonb_array_elements(coalesce(in_public_fields, '[]'::jsonb)) WITH ORDINALITY AS t(pf, ord)
                 WHERE coalesce(pf->>'dataPath', pf->>'path', pf->>'field') = v_fname
                 LIMIT 1;
                v_fids := coalesce(v_f->'fieldIds', v_pub->'pathIds', CASE WHEN v_lid IS NOT NULL THEN jsonb_build_array(v_lid) ELSE NULL END);
                v_out := v_out || jsonb_build_array(jsonb_build_object(
                    'userSettingId', v_f->>'userSettingId',
                    'kind', 'filter_item',
                    'presentation', coalesce(nullif(v_f->>'userSettingPresentation', ''), nullif(v_pub->>'title', ''), v_fname),
                    'viewMode', v_vm,
                    'effectiveViewMode', v_eff_vm,
                    'state', coalesce(nullif(v_f->>'state', ''), 'enabled'),
                    'use', coalesce((v_f->>'use')::boolean, true),
                    'leftValueReadOnly', true,
                    'fieldIds', v_fids,
                    'fieldPath', v_fname,
                    'scalarKind', coalesce(v_pub->>'scalarKind', v_pub->>'kind', 'string'),
                    'op', coalesce(nullif(v_f->>'op', ''), 'eq'),
                    'value', v_f->'value'
                ));
            END IF;
        ELSIF v_f->>'kind' = 'group' THEN
            v_out := v_out || a_skd_extract_filter_user_settings(v_f->'items', in_public_fields);
        END IF;
    END LOOP;
    RETURN v_out;
END;
$$;
REVOKE ALL ON FUNCTION a_skd_extract_filter_user_settings(jsonb, jsonb) FROM PUBLIC, r1_runtime;

CREATE OR REPLACE FUNCTION a_skd_extract_user_settings_catalog(
    in_report a_skd_report_map,
    in_base_variant jsonb
) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE AS
$$
DECLARE
    v_items jsonb := '[]'::jsonb;
    v_p jsonb;
    v_ord integer;
    v_vm text;
    v_eff_vm text;
    v_pid integer;
    v_uid text;
    v_cur_val jsonb;
BEGIN
    FOR v_p, v_ord IN
        SELECT elem, ord::integer
          FROM jsonb_array_elements(coalesce(in_report.parameters, '[]'::jsonb)) WITH ORDINALITY AS t(elem, ord)
    LOOP
        IF coalesce((v_p->>'useRestriction')::boolean, false) THEN
            CONTINUE;
        END IF;
        v_vm := lower(coalesce(nullif(v_p->>'viewMode', ''), 'auto'));
        IF v_vm = 'inaccessible' THEN
            CONTINUE;
        END IF;
        v_eff_vm := CASE WHEN v_vm IN ('quick_access', 'auto') THEN 'quick_access' ELSE 'normal' END;
        v_pid := coalesce(CASE WHEN pg_input_is_valid(v_p->>'paramId', 'integer') THEN (v_p->>'paramId')::integer ELSE NULL END, v_ord);
        v_uid := coalesce(nullif(v_p->>'userSettingId', ''), 'param:' || v_pid::text);
        v_cur_val := coalesce(in_base_variant->'parameters'->(v_p->>'name'), v_p->'defaultValue');
        v_items := v_items || jsonb_build_array(jsonb_build_object(
            'userSettingId', v_uid,
            'kind', 'parameter',
            'presentation', coalesce(nullif(v_p->>'userSettingPresentation', ''), nullif(v_p->>'title', ''), v_p->>'name'),
            'viewMode', v_vm,
            'effectiveViewMode', v_eff_vm,
            'state', coalesce(nullif(v_p->>'state', ''), 'enabled'),
            'use', (v_cur_val IS NOT NULL AND jsonb_typeof(v_cur_val) <> 'null' AND coalesce(v_cur_val->>'kind', '') <> 'null'),
            'paramId', v_pid,
            'paramName', v_p->>'name',
            'scalarKind', coalesce(v_p->>'scalarKind', 'string'),
            'required', coalesce((v_p->>'required')::boolean, false),
            'value', v_cur_val
        ) || CASE WHEN jsonb_typeof(v_p->'availableValues') = 'array' AND jsonb_array_length(v_p->'availableValues') > 0
                  THEN jsonb_build_object('availableValues', v_p->'availableValues')
                  ELSE '{}'::jsonb END);
    END LOOP;

    v_items := v_items || a_skd_extract_filter_user_settings(in_base_variant->'filter', in_report.public_fields);
    RETURN v_items;
END;
$$;
REVOKE ALL ON FUNCTION a_skd_extract_user_settings_catalog(a_skd_report_map, jsonb) FROM PUBLIC, r1_runtime;

CREATE OR REPLACE FUNCTION a_skd_collect_inaccessible_filters(in_filters jsonb)
RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE AS
$$
DECLARE
    v_out jsonb := '[]'::jsonb;
    v_f jsonb;
BEGIN
    IF in_filters IS NULL OR jsonb_typeof(in_filters) <> 'array' THEN
        RETURN v_out;
    END IF;
    FOR v_f IN SELECT value FROM jsonb_array_elements(in_filters)
    LOOP
        IF jsonb_typeof(v_f) <> 'object' THEN CONTINUE; END IF;
        IF lower(coalesce(v_f->>'viewMode', '')) = 'inaccessible' THEN
            v_out := v_out || jsonb_build_array(v_f);
        ELSIF v_f->>'kind' = 'group' THEN
            v_out := v_out || a_skd_collect_inaccessible_filters(v_f->'items');
        END IF;
    END LOOP;
    RETURN v_out;
END;
$$;
REVOKE ALL ON FUNCTION a_skd_collect_inaccessible_filters(jsonb) FROM PUBLIC, r1_runtime;

CREATE OR REPLACE FUNCTION a_skd_apply_filter_overrides(
    in_filters jsonb,
    in_overrides jsonb
) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE AS
$$
DECLARE
    v_out jsonb := '[]'::jsonb;
    v_f jsonb;
    v_uid text;
    v_ov jsonb;
    v_patched jsonb;
BEGIN
    IF in_filters IS NULL OR jsonb_typeof(in_filters) <> 'array' THEN
        RETURN v_out;
    END IF;
    FOR v_f IN SELECT value FROM jsonb_array_elements(in_filters)
    LOOP
        IF jsonb_typeof(v_f) <> 'object' THEN
            v_out := v_out || jsonb_build_array(v_f);
            CONTINUE;
        END IF;
        -- Inaccessible items are strictly immutable and never overridden.
        IF lower(coalesce(v_f->>'viewMode', '')) = 'inaccessible' THEN
            v_out := v_out || jsonb_build_array(v_f);
            CONTINUE;
        END IF;
        v_uid := nullif(v_f->>'userSettingId', '');
        IF v_uid IS NOT NULL AND in_overrides ? v_uid THEN
            v_ov := in_overrides->v_uid;
            -- Read-only leftValue: keep v_f->>'field' untouched!
            v_patched := v_f || jsonb_build_object(
                'use', coalesce((v_ov->>'use')::boolean, true),
                'op', coalesce(nullif(btrim(v_ov->>'op'), ''), v_f->>'op', 'eq')
            );
            IF v_ov ? 'value' THEN
                v_patched := v_patched || jsonb_build_object('value', v_ov->'value');
            END IF;
            IF coalesce(v_ov->>'state', '') <> '' THEN
                v_patched := v_patched || jsonb_build_object('state', v_ov->>'state');
            END IF;
            v_out := v_out || jsonb_build_array(v_patched);
        ELSIF v_f->>'kind' = 'group' THEN
            v_out := v_out || jsonb_build_array(
                jsonb_set(v_f, '{items}', a_skd_apply_filter_overrides(v_f->'items', in_overrides))
            );
        ELSE
            v_out := v_out || jsonb_build_array(v_f);
        END IF;
    END LOOP;
    RETURN v_out;
END;
$$;
REVOKE ALL ON FUNCTION a_skd_apply_filter_overrides(jsonb, jsonb) FROM PUBLIC, r1_runtime;

DROP FUNCTION IF EXISTS a_skd_resolve_user_settings_wire(a_skd_report_map, jsonb, jsonb) CASCADE;
DROP FUNCTION IF EXISTS a_skd_resolve_user_settings_wire(a_skd_report_map, jsonb, jsonb, jsonb) CASCADE;
CREATE OR REPLACE FUNCTION a_skd_resolve_user_settings_wire(
    in_refs text[],
    in_report a_skd_report_map,
    in_base_variant jsonb,
    in_raw jsonb,
    in_functional_options jsonb DEFAULT '{}'::jsonb,
    OUT out_resolved jsonb,
    OUT out_diagnostics jsonb,
    OUT out_is_wire boolean
)
LANGUAGE plpgsql STABLE AS
$$
DECLARE
    v_hidden text[];
    v_inacc_filters jsonb;
    v_inacc_filter_ids text[];
    v_inacc_params text[];
    v_base_uid_map jsonb := '{}'::jsonb;
    v_filter_overrides jsonb := '{}'::jsonb;
    v_params jsonb := '{}'::jsonb;
    v_has_params boolean := false;
    v_has_filter_ov boolean := false;
    v_item jsonb;
    v_uid text;
    v_kind text;
    v_p jsonb;
    v_p_name text;
    v_add jsonb;
    v_k text;
    v_v jsonb;
    v_arr jsonb;
    v_elem jsonb;
    v_path text;
    v_path2 text;
    v_dec jsonb;
    v_sub_diags jsonb;
    v_filters jsonb;
    v_extra_filters jsonb := '[]'::jsonb;
    v_rule jsonb;
    v_rule_fields jsonb;
    v_rule_filters jsonb;
    v_rf jsonb;
    v_app jsonb := '[]'::jsonb;
    v_fo_opt text;
    v_fo_opt2 text;
BEGIN
    out_resolved := '{}'::jsonb;
    out_diagnostics := '[]'::jsonb;
    out_is_wire := false;

    IF in_raw IS NULL OR jsonb_typeof(in_raw) <> 'object' THEN
        RETURN;
    END IF;

    SELECT coalesce(array_agg(x), ARRAY[]::text[]) INTO v_hidden
      FROM jsonb_array_elements_text(
          coalesce(in_report.hidden_fields, '[]'::jsonb) || coalesce(in_base_variant->'hiddenFields', '[]'::jsonb)
      ) x;

    SELECT coalesce(array_agg(p->>'name'), ARRAY[]::text[]) INTO v_inacc_params
      FROM jsonb_array_elements(coalesce(in_report.parameters, '[]'::jsonb)) p
     WHERE coalesce((p->>'useRestriction')::boolean, false)
        OR lower(coalesce(p->>'viewMode', 'auto')) = 'inaccessible';

    v_inacc_filters := a_skd_collect_inaccessible_filters(in_base_variant->'filter');
    SELECT coalesce(array_agg(f->>'userSettingId'), ARRAY[]::text[]) INTO v_inacc_filter_ids
      FROM jsonb_array_elements(v_inacc_filters) f
     WHERE coalesce(f->>'userSettingId', '') <> '';

    -- Non-wire legacy flat settings: enforce inaccessible protection AND functional_options (SKV2-01)!
    IF NOT a_skd_is_wire_settings(in_raw) THEN
        out_resolved := in_raw;
        IF in_functional_options IS NOT NULL AND jsonb_typeof(in_functional_options) = 'object' AND in_functional_options <> '{}'::jsonb THEN
            SELECT r.out_variant, r.out_diags
              INTO out_resolved, v_sub_diags
              FROM a_skd_sanitize_variant_for_functional_options(
                  out_resolved, in_report.public_fields, in_report.parameters, in_functional_options, false
              ) r;
            out_diagnostics := out_diagnostics || coalesce(v_sub_diags, '[]'::jsonb);
        END IF;
        IF jsonb_typeof(out_resolved->'parameters') = 'object' AND cardinality(v_inacc_params) > 0 THEN
            out_resolved := jsonb_set(out_resolved, '{parameters}', (out_resolved->'parameters') - v_inacc_params);
        END IF;
        IF jsonb_typeof(out_resolved->'filter') = 'array' AND jsonb_array_length(v_inacc_filters) > 0 THEN
            out_resolved := jsonb_set(out_resolved, '{filter}', v_inacc_filters || (out_resolved->'filter'));
        END IF;
        RETURN;
    END IF;

    out_is_wire := true;

    -- Build map of accessible userSettingId filter items from base variant
    SELECT coalesce(jsonb_object_agg(item->>'userSettingId', item), '{}'::jsonb)
      INTO v_base_uid_map
      FROM jsonb_array_elements(a_skd_extract_filter_user_settings(in_base_variant->'filter', in_report.public_fields)) item;

    -- 1. Decode items keyed by user_setting_id
    FOR v_item IN SELECT value FROM jsonb_array_elements(in_raw->'items')
    LOOP
        IF jsonb_typeof(v_item) <> 'object' THEN CONTINUE; END IF;
        v_uid := nullif(v_item->>'user_setting_id', '');
        v_kind := coalesce(v_item->>'kind', '');
        IF v_uid IS NULL THEN CONTINUE; END IF;

        IF v_uid = ANY(v_inacc_filter_ids) THEN
            out_diagnostics := out_diagnostics || jsonb_build_array(jsonb_build_object(
                'code', 'inaccessible_stripped',
                'severity', 'info',
                'message', format('Inaccessible setting %s cannot be overridden.', v_uid),
                'userSettingId', v_uid
            ));
            CONTINUE;
        END IF;

        IF v_kind = 'parameter' THEN
            SELECT p INTO v_p
              FROM jsonb_array_elements(coalesce(in_report.parameters, '[]'::jsonb)) WITH ORDINALITY AS t(p, ord)
             WHERE (coalesce(p->>'userSettingId', '') = v_uid)
                OR (
                    pg_input_is_valid(v_item->>'param_id', 'integer')
                    AND coalesce(
                        CASE WHEN pg_input_is_valid(p->>'paramId', 'integer') THEN (p->>'paramId')::integer ELSE NULL END,
                        ord::integer
                    ) = (v_item->>'param_id')::integer
                )
             LIMIT 1;
            IF v_p IS NULL THEN
                out_diagnostics := out_diagnostics || jsonb_build_array(jsonb_build_object(
                    'code', 'missing_parameter',
                    'severity', 'warning',
                    'message', format('Saved parameter %s is no longer in the report.', coalesce(v_item->>'param_id', v_uid)),
                    'userSettingId', v_uid
                ));
                CONTINUE;
            END IF;
            v_p_name := v_p->>'name';
            v_fo_opt := a_skd_disabled_option_name(v_p, in_functional_options);
            IF v_fo_opt IS NOT NULL THEN
                out_diagnostics := out_diagnostics || jsonb_build_array(jsonb_build_object(
                    'code', 'functional_option_disabled',
                    'severity', 'info',
                    'functionalOption', v_fo_opt,
                    'paramName', v_p_name,
                    'message', format('Parameter %s is disabled by functional option %s.', v_p_name, v_fo_opt),
                    'userSettingId', v_uid
                ));
                CONTINUE;
            END IF;
            IF v_p_name = ANY(v_inacc_params) THEN
                out_diagnostics := out_diagnostics || jsonb_build_array(jsonb_build_object(
                    'code', 'inaccessible_stripped',
                    'severity', 'info',
                    'message', format('Parameter %s is inaccessible.', v_p_name),
                    'userSettingId', v_uid
                ));
                CONTINUE;
            END IF;
            v_has_params := true;
            IF coalesce((v_item->>'use')::boolean, true) AND v_item ? 'value' THEN
                v_params := v_params || jsonb_build_object(v_p_name, v_item->'value');
            ELSE
                v_params := v_params || jsonb_build_object(v_p_name, 'null'::jsonb);
            END IF;
        ELSIF v_kind = 'filter_item' THEN
            IF v_base_uid_map ? v_uid THEN
                v_path := v_base_uid_map->v_uid->>'fieldPath';
                v_fo_opt := a_skd_field_disabled_option(v_path, in_report.public_fields, in_functional_options);
                IF v_fo_opt IS NOT NULL THEN
                    out_diagnostics := out_diagnostics || jsonb_build_array(jsonb_build_object(
                        'code', 'functional_option_disabled',
                        'severity', 'info',
                        'functionalOption', v_fo_opt,
                        'field', v_path,
                        'message', format('Filter %s is disabled by functional option %s.', v_path, v_fo_opt),
                        'userSettingId', v_uid
                    ));
                    CONTINUE;
                END IF;
                v_filter_overrides := v_filter_overrides || jsonb_build_object(v_uid, v_item);
                v_has_filter_ov := true;
            ELSE
                -- Check if it matches a known accessible field (ad-hoc filter item)
                v_path := a_skd_resolve_field_ids(in_refs, v_item->'field_ids', in_report.public_fields);
                v_fo_opt := a_skd_field_disabled_option(v_path, in_report.public_fields, in_functional_options);
                IF v_fo_opt IS NOT NULL THEN
                    out_diagnostics := out_diagnostics || jsonb_build_array(jsonb_build_object(
                        'code', 'functional_option_disabled',
                        'severity', 'info',
                        'functionalOption', v_fo_opt,
                        'field', v_path,
                        'message', format('Saved user filter on %s is disabled by functional option %s.', v_path, v_fo_opt),
                        'userSettingId', v_uid,
                        'pathIds', coalesce(v_item->'field_ids', '[]'::jsonb)
                    ));
                ELSIF v_path IS NULL OR v_path = ANY(v_hidden) THEN
                    out_diagnostics := out_diagnostics || jsonb_build_array(jsonb_build_object(
                        'code', 'missing_field',
                        'severity', 'warning',
                        'message', format('Saved user filter %s references an unavailable field.', v_uid),
                        'userSettingId', v_uid,
                        'pathIds', coalesce(v_item->'field_ids', '[]'::jsonb)
                    ));
                ELSE
                    v_extra_filters := v_extra_filters || jsonb_build_array(jsonb_build_object(
                        'kind', 'cond',
                        'field', v_path,
                        'fieldIds', v_item->'field_ids',
                        'op', coalesce(nullif(btrim(v_item->>'op'), ''), 'eq'),
                        'use', coalesce((v_item->>'use')::boolean, true),
                        'userSettingId', v_uid
                    ) || CASE WHEN v_item ? 'value' THEN jsonb_build_object('value', v_item->'value') ELSE '{}'::jsonb END);
                END IF;
            END IF;
        END IF;
    END LOOP;

    -- 2. Decode additional_settings strictly by numeric IDs
    v_add := in_raw->'additional_settings';
    IF jsonb_typeof(v_add) = 'object' THEN
        IF jsonb_typeof(v_add->'parameter_ids') = 'object' THEN
            FOR v_k, v_v IN SELECT * FROM jsonb_each(v_add->'parameter_ids')
            LOOP
                IF NOT pg_input_is_valid(v_k, 'integer') THEN CONTINUE; END IF;
                SELECT p INTO v_p
                  FROM jsonb_array_elements(coalesce(in_report.parameters, '[]'::jsonb)) WITH ORDINALITY AS t(p, ord)
                 WHERE coalesce(
                     CASE WHEN pg_input_is_valid(p->>'paramId', 'integer') THEN (p->>'paramId')::integer ELSE NULL END,
                     ord::integer
                 ) = v_k::integer
                 LIMIT 1;
                IF v_p IS NULL THEN
                    out_diagnostics := out_diagnostics || jsonb_build_array(jsonb_build_object(
                        'code', 'missing_parameter',
                        'severity', 'warning',
                        'message', format('Saved parameter #%s no longer exists.', v_k)
                    ));
                    CONTINUE;
                END IF;
                v_p_name := v_p->>'name';
                v_fo_opt := a_skd_disabled_option_name(v_p, in_functional_options);
                IF v_fo_opt IS NOT NULL THEN
                    out_diagnostics := out_diagnostics || jsonb_build_array(jsonb_build_object(
                        'code', 'functional_option_disabled',
                        'severity', 'info',
                        'functionalOption', v_fo_opt,
                        'paramName', v_p_name,
                        'message', format('Saved parameter %s is disabled by functional option %s.', v_p_name, v_fo_opt)
                    ));
                    CONTINUE;
                END IF;
                IF v_p_name = ANY(v_inacc_params) THEN CONTINUE; END IF;
                IF NOT (v_params ? v_p_name) THEN
                    v_has_params := true;
                    v_params := v_params || jsonb_build_object(v_p_name, v_v);
                END IF;
            END LOOP;
        END IF;

        IF jsonb_typeof(v_add->'selection_ids') = 'array' THEN
            v_arr := '[]'::jsonb;
            FOR v_elem IN SELECT value FROM jsonb_array_elements(v_add->'selection_ids')
            LOOP
                v_path := a_skd_resolve_field_ids(in_refs, v_elem, in_report.public_fields);
                v_fo_opt := a_skd_field_disabled_option(v_path, in_report.public_fields, in_functional_options);
                IF v_fo_opt IS NOT NULL THEN
                    out_diagnostics := out_diagnostics || jsonb_build_array(jsonb_build_object(
                        'code', 'functional_option_disabled',
                        'severity', 'info',
                        'functionalOption', v_fo_opt,
                        'field', v_path,
                        'message', format('Selected field %s is disabled by functional option %s.', v_path, v_fo_opt),
                        'pathIds', v_elem
                    ));
                    CONTINUE;
                END IF;
                IF v_path IS NULL OR v_path = ANY(v_hidden) THEN
                    out_diagnostics := out_diagnostics || jsonb_build_array(jsonb_build_object(
                        'code', 'missing_field',
                        'severity', 'warning',
                        'message', format('Selected field %s is no longer available.', v_elem::text),
                        'pathIds', v_elem
                    ));
                    CONTINUE;
                END IF;
                v_arr := v_arr || jsonb_build_array(v_path);
            END LOOP;
            out_resolved := out_resolved || jsonb_build_object('selection', v_arr);
        END IF;

        IF jsonb_typeof(v_add->'order_ids') = 'array' THEN
            v_arr := '[]'::jsonb;
            FOR v_elem IN SELECT value FROM jsonb_array_elements(v_add->'order_ids')
            LOOP
                v_path := a_skd_resolve_field_ids(in_refs, v_elem->'field_ids', in_report.public_fields);
                v_fo_opt := a_skd_field_disabled_option(v_path, in_report.public_fields, in_functional_options);
                IF v_fo_opt IS NOT NULL THEN
                    out_diagnostics := out_diagnostics || jsonb_build_array(jsonb_build_object(
                        'code', 'functional_option_disabled',
                        'severity', 'info',
                        'functionalOption', v_fo_opt,
                        'field', v_path,
                        'message', format('Order field %s is disabled by functional option %s.', v_path, v_fo_opt),
                        'pathIds', coalesce(v_elem->'field_ids', '[]'::jsonb)
                    ));
                    CONTINUE;
                END IF;
                IF v_path IS NULL OR v_path = ANY(v_hidden) THEN
                    out_diagnostics := out_diagnostics || jsonb_build_array(jsonb_build_object(
                        'code', 'missing_field',
                        'severity', 'warning',
                        'message', format('Order field %s is no longer available.', coalesce((v_elem->'field_ids')::text, '[]')),
                        'pathIds', coalesce(v_elem->'field_ids', '[]'::jsonb)
                    ));
                    CONTINUE;
                END IF;
                v_arr := v_arr || jsonb_build_array(jsonb_build_object(
                    'field', v_path,
                    'dir', CASE WHEN lower(coalesce(v_elem->>'dir', 'asc')) = 'desc' THEN 'desc' ELSE 'asc' END
                ));
            END LOOP;
            out_resolved := out_resolved || jsonb_build_object('order', v_arr);
        END IF;

        IF jsonb_typeof(v_add->'filter_ids') = 'array' THEN
            v_arr := '[]'::jsonb;
            FOR v_elem IN SELECT value FROM jsonb_array_elements(v_add->'filter_ids')
            LOOP
                SELECT r.out_expr, r.out_diags INTO v_dec, v_sub_diags
                  FROM a_skd_decode_filter_ids(in_refs, v_elem, in_report.public_fields, v_hidden, in_functional_options) r;
                out_diagnostics := out_diagnostics || coalesce(v_sub_diags, '[]'::jsonb);
                IF v_dec IS NOT NULL THEN
                    v_arr := v_arr || jsonb_build_array(v_dec);
                END IF;
            END LOOP;
            -- Always preserve inaccessible filters + any userSettingId overrides not already in filter_ids!
            v_filters := v_inacc_filters;
            IF v_has_filter_ov THEN
                FOR v_elem IN SELECT value FROM jsonb_array_elements(a_skd_apply_filter_overrides(in_base_variant->'filter', v_filter_overrides))
                LOOP
                    IF lower(coalesce(v_elem->>'viewMode', '')) = 'inaccessible' THEN CONTINUE; END IF;
                    IF coalesce(v_elem->>'userSettingId', '') <> '' AND v_filter_overrides ? (v_elem->>'userSettingId') THEN
                        v_filters := v_filters || jsonb_build_array(v_elem);
                    END IF;
                END LOOP;
            END IF;
            out_resolved := out_resolved || jsonb_build_object('filter', v_filters || v_extra_filters || v_arr);
        END IF;

        IF jsonb_typeof(v_add->'group_filter_ids') = 'array' THEN
            v_arr := '[]'::jsonb;
            FOR v_elem IN SELECT value FROM jsonb_array_elements(v_add->'group_filter_ids')
            LOOP
                v_path := a_skd_resolve_field_ids(in_refs, v_elem->'group_field_ids', in_report.public_fields);
                v_path2 := a_skd_resolve_resource_ids(in_refs, v_elem->'field_ids', in_report, in_base_variant);
                v_fo_opt := coalesce(
                    a_skd_field_disabled_option(v_path, in_report.public_fields, in_functional_options),
                    a_skd_field_disabled_option(v_path2, in_report.public_fields, in_functional_options)
                );
                IF v_fo_opt IS NOT NULL THEN
                    out_diagnostics := out_diagnostics || jsonb_build_array(jsonb_build_object(
                        'code', 'functional_option_disabled',
                        'severity', 'info',
                        'functionalOption', v_fo_opt,
                        'message', format('Saved group filter is disabled by functional option %s.', v_fo_opt)
                    ));
                    CONTINUE;
                END IF;
                IF v_path IS NULL OR v_path2 IS NULL THEN
                    out_diagnostics := out_diagnostics || jsonb_build_array(jsonb_build_object(
                        'code', 'missing_field',
                        'severity', 'warning',
                        'message', 'Saved group filter field is no longer available.'
                    ));
                    CONTINUE;
                END IF;
                v_arr := v_arr || jsonb_build_array(jsonb_build_object(
                    'groupField', v_path,
                    'field', v_path2,
                    'op', coalesce(nullif(btrim(v_elem->>'op'), ''), 'eq'),
                    'use', coalesce((v_elem->>'use')::boolean, true)
                ) || CASE WHEN v_elem ? 'value' THEN jsonb_build_object('value', v_elem->'value') ELSE '{}'::jsonb END);
            END LOOP;
            out_resolved := out_resolved || jsonb_build_object('groupFilters', v_arr);
        END IF;

        IF jsonb_typeof(v_add->'group_field_ids') = 'array' THEN
            v_arr := '[]'::jsonb;
            FOR v_elem IN SELECT value FROM jsonb_array_elements(v_add->'group_field_ids')
            LOOP
                v_path := a_skd_resolve_field_ids(in_refs, v_elem, in_report.public_fields);
                v_fo_opt := a_skd_field_disabled_option(v_path, in_report.public_fields, in_functional_options);
                IF v_fo_opt IS NOT NULL THEN
                    out_diagnostics := out_diagnostics || jsonb_build_array(jsonb_build_object(
                        'code', 'functional_option_disabled',
                        'severity', 'info',
                        'functionalOption', v_fo_opt,
                        'field', v_path,
                        'message', format('Group field %s is disabled by functional option %s.', v_path, v_fo_opt),
                        'pathIds', v_elem
                    ));
                    CONTINUE;
                END IF;
                IF v_path IS NULL OR v_path = ANY(v_hidden) THEN
                    out_diagnostics := out_diagnostics || jsonb_build_array(jsonb_build_object(
                        'code', 'missing_field',
                        'severity', 'warning',
                        'message', format('Group field %s is no longer available.', v_elem::text),
                        'pathIds', v_elem
                    ));
                    CONTINUE;
                END IF;
                v_arr := v_arr || jsonb_build_array(v_path);
            END LOOP;
            out_resolved := out_resolved || jsonb_build_object('groupFields', v_arr);
        END IF;

        IF jsonb_typeof(v_add->'group_type_ids') = 'array' THEN
            DECLARE
                v_gtypes jsonb := '{}'::jsonb;
                v_gt_mode text;
            BEGIN
                FOR v_elem IN SELECT value FROM jsonb_array_elements(v_add->'group_type_ids')
                LOOP
                    v_gt_mode := lower(coalesce(v_elem->>'group_type', ''));
                    IF v_gt_mode NOT IN ('items', 'hierarchy', 'hierarchy_only') THEN CONTINUE; END IF;
                    v_path := a_skd_resolve_field_ids(in_refs, v_elem->'field_ids', in_report.public_fields);
                    v_fo_opt := a_skd_field_disabled_option(v_path, in_report.public_fields, in_functional_options);
                    IF v_fo_opt IS NOT NULL THEN
                        out_diagnostics := out_diagnostics || jsonb_build_array(jsonb_build_object(
                            'code', 'functional_option_disabled',
                            'severity', 'info',
                            'functionalOption', v_fo_opt,
                            'field', v_path,
                            'message', format('Group type for %s is disabled by functional option %s.', v_path, v_fo_opt),
                            'pathIds', coalesce(v_elem->'field_ids', '[]'::jsonb)
                        ));
                        CONTINUE;
                    END IF;
                    IF v_path IS NULL OR v_path = ANY(v_hidden) THEN
                        out_diagnostics := out_diagnostics || jsonb_build_array(jsonb_build_object(
                            'code', 'missing_field',
                            'severity', 'warning',
                            'message', format('Group type field %s is no longer available.', coalesce((v_elem->'field_ids')::text, '[]')),
                            'pathIds', coalesce(v_elem->'field_ids', '[]'::jsonb)
                        ));
                        CONTINUE;
                    END IF;
                    v_gtypes := v_gtypes || jsonb_build_object(v_path, v_gt_mode);
                END LOOP;
                IF v_gtypes <> '{}'::jsonb THEN
                    out_resolved := out_resolved || jsonb_build_object('groupTypes', v_gtypes);
                END IF;
            END;
        END IF;

        IF v_add ? 'pivot_ids' THEN
            IF jsonb_typeof(v_add->'pivot_ids') = 'null' THEN
                out_resolved := out_resolved || jsonb_build_object('pivot', 'null'::jsonb);
            ELSIF jsonb_typeof(v_add->'pivot_ids') = 'object' THEN
                v_path := a_skd_resolve_field_ids(in_refs, v_add->'pivot_ids'->'row_field_ids', in_report.public_fields);
                v_path2 := a_skd_resolve_field_ids(in_refs, v_add->'pivot_ids'->'col_field_ids', in_report.public_fields);
                v_fo_opt := a_skd_field_disabled_option(v_path, in_report.public_fields, in_functional_options);
                v_fo_opt2 := a_skd_field_disabled_option(v_path2, in_report.public_fields, in_functional_options);
                IF v_fo_opt IS NOT NULL OR v_fo_opt2 IS NOT NULL THEN
                    out_resolved := out_resolved || jsonb_build_object('pivot', 'null'::jsonb);
                    out_diagnostics := out_diagnostics || jsonb_build_array(jsonb_build_object(
                        'code', 'functional_option_disabled',
                        'severity', 'info',
                        'functionalOption', coalesce(v_fo_opt, v_fo_opt2),
                        'message', format('Saved pivot axis is disabled by functional option %s; pivot cleared.', coalesce(v_fo_opt, v_fo_opt2))
                    ));
                ELSIF v_path IS NOT NULL AND v_path2 IS NOT NULL THEN
                    out_resolved := out_resolved || jsonb_build_object('pivot', jsonb_build_object('rowField', v_path, 'colField', v_path2));
                ELSE
                    out_resolved := out_resolved || jsonb_build_object('pivot', 'null'::jsonb);
                    out_diagnostics := out_diagnostics || jsonb_build_array(jsonb_build_object(
                        'code', 'missing_field',
                        'severity', 'warning',
                        'message', 'Saved pivot axis is no longer available; pivot cleared.'
                    ));
                END IF;
            END IF;
        END IF;

        IF v_add->>'detail_mode' IN ('records', 'aggregated') THEN
            out_resolved := out_resolved || jsonb_build_object('detailMode', v_add->>'detail_mode');
        END IF;
        IF jsonb_typeof(v_add->'include_details') = 'boolean' THEN
            out_resolved := out_resolved || jsonb_build_object('includeDetails', v_add->'include_details');
        END IF;
        IF jsonb_typeof(v_add->'show_grand_total') = 'boolean' THEN
            out_resolved := out_resolved || jsonb_build_object('showGrandTotal', v_add->'show_grand_total');
        END IF;
        IF v_add->>'totals_placement' IN ('begin', 'end', 'none') THEN
            out_resolved := out_resolved || jsonb_build_object('totalsPlacement', v_add->>'totals_placement');
        END IF;

        IF jsonb_typeof(v_add->'resource_ids') = 'array' THEN
            v_arr := '[]'::jsonb;
            FOR v_elem IN SELECT value FROM jsonb_array_elements(v_add->'resource_ids')
            LOOP
                v_path := a_skd_resolve_resource_ids(in_refs, v_elem, in_report, in_base_variant);
                v_fo_opt := a_skd_field_disabled_option(v_path, in_report.public_fields, in_functional_options);
                IF v_fo_opt IS NOT NULL THEN
                    out_diagnostics := out_diagnostics || jsonb_build_array(jsonb_build_object(
                        'code', 'functional_option_disabled',
                        'severity', 'info',
                        'functionalOption', v_fo_opt,
                        'field', v_path,
                        'message', format('Resource %s is disabled by functional option %s.', v_path, v_fo_opt),
                        'pathIds', v_elem
                    ));
                    CONTINUE;
                END IF;
                IF v_path IS NULL THEN
                    out_diagnostics := out_diagnostics || jsonb_build_array(jsonb_build_object(
                        'code', 'missing_field',
                        'severity', 'warning',
                        'message', format('Resource %s is no longer available.', v_elem::text),
                        'pathIds', v_elem
                    ));
                    CONTINUE;
                END IF;
                v_arr := v_arr || jsonb_build_array(v_path);
            END LOOP;
            out_resolved := out_resolved || jsonb_build_object('resources', v_arr);
        END IF;

        IF jsonb_typeof(v_add->'appearance_ids') = 'array' THEN
            FOR v_rule IN SELECT value FROM jsonb_array_elements(v_add->'appearance_ids')
            LOOP
                v_rule_fields := '[]'::jsonb;
                IF jsonb_typeof(v_rule->'field_ids') = 'array' THEN
                    FOR v_elem IN SELECT value FROM jsonb_array_elements(v_rule->'field_ids')
                    LOOP
                        v_path := a_skd_resolve_field_ids(in_refs, v_elem, in_report.public_fields);
                        v_fo_opt := a_skd_field_disabled_option(v_path, in_report.public_fields, in_functional_options);
                        IF v_fo_opt IS NOT NULL THEN
                            out_diagnostics := out_diagnostics || jsonb_build_array(jsonb_build_object(
                                'code', 'functional_option_disabled',
                                'severity', 'info',
                                'functionalOption', v_fo_opt,
                                'field', v_path,
                                'message', format('Appearance field %s is disabled by functional option %s.', v_path, v_fo_opt),
                                'pathIds', v_elem
                            ));
                        ELSIF v_path IS NOT NULL THEN
                            v_rule_fields := v_rule_fields || jsonb_build_array(v_path);
                        END IF;
                    END LOOP;
                END IF;
                v_rule_filters := '[]'::jsonb;
                IF jsonb_typeof(v_rule->'filter_ids') = 'array' THEN
                    FOR v_rf IN SELECT value FROM jsonb_array_elements(v_rule->'filter_ids')
                    LOOP
                        SELECT r.out_expr, r.out_diags INTO v_dec, v_sub_diags
                          FROM a_skd_decode_filter_ids(in_refs, v_rf, in_report.public_fields, v_hidden, in_functional_options) r;
                        out_diagnostics := out_diagnostics || coalesce(v_sub_diags, '[]'::jsonb);
                        IF v_dec IS NOT NULL THEN
                            v_rule_filters := v_rule_filters || jsonb_build_array(v_dec);
                        END IF;
                    END LOOP;
                END IF;
                v_app := v_app || jsonb_build_array(jsonb_build_object(
                    'presentation', coalesce(v_rule->>'presentation', ''),
                    'use', coalesce((v_rule->>'use')::boolean, true),
                    'fields', v_rule_fields,
                    'filter', v_rule_filters,
                    'style', coalesce(v_rule->'style', '{}'::jsonb)
                ));
            END LOOP;
            out_resolved := out_resolved || jsonb_build_object('appearance', v_app);
        END IF;
    END IF;

    -- If no explicit additional_settings.filter_ids was sent, apply userSettingId filter overrides to base filters
    IF NOT (out_resolved ? 'filter') AND (v_has_filter_ov OR jsonb_array_length(v_extra_filters) > 0) THEN
        out_resolved := out_resolved || jsonb_build_object(
            'filter',
            a_skd_apply_filter_overrides(in_base_variant->'filter', v_filter_overrides) || v_extra_filters
        );
    END IF;

    IF v_has_params THEN
        out_resolved := out_resolved || jsonb_build_object('parameters', v_params);
    END IF;
END;
$$;
REVOKE ALL ON FUNCTION a_skd_resolve_user_settings_wire(text[], a_skd_report_map, jsonb, jsonb, jsonb) FROM PUBLIC, r1_runtime;

CREATE OR REPLACE FUNCTION a_skd_list_custom_variants(
    ctx a_ctx,
    in_report_code text
) RETURNS jsonb
LANGUAGE sql STABLE AS
$$
    SELECT coalesce(jsonb_agg(
        jsonb_build_object(
            'name', v.variant_key,
            'variantKey', v.variant_key,
            'presentation', v.presentation,
            'isShared', v.is_shared,
            'isOwner', (v.owner_user_ref = ctx.current_user_ref),
            'baseVariant', v.base_variant,
            'source', CASE WHEN v.is_shared THEN 'shared' ELSE 'user' END,
            'updatedAt', v.updated_at
        ) ORDER BY v.is_shared DESC, v.presentation ASC, v.variant_key ASC
    ), '[]'::jsonb)
    FROM (
        SELECT DISTINCT ON (r.variant_key) r.*
        FROM a_skd_report_variants r
        WHERE r.site = ctx.site AND r.report_code = in_report_code
          AND (r.owner_user_ref = ctx.current_user_ref OR r.is_shared)
        ORDER BY r.variant_key, (r.owner_user_ref = ctx.current_user_ref) DESC, r.updated_at DESC
    ) v;
$$;
REVOKE ALL ON FUNCTION a_skd_list_custom_variants(a_ctx, text) FROM PUBLIC, r1_runtime;

DROP FUNCTION IF EXISTS a_skd_resolve_effective_base_variant(a_ctx, a_skd_report_map, text);
CREATE OR REPLACE FUNCTION a_skd_resolve_effective_base_variant(
    in_refs text[],
    ctx a_ctx,
    in_report a_skd_report_map,
    in_requested_variant text,
    OUT out_variant_name text,
    OUT out_base_variant jsonb,
    OUT out_is_custom boolean,
    OUT out_refresh_diags jsonb
)
LANGUAGE plpgsql STABLE AS
$$
DECLARE
    v_req text := nullif(btrim(coalesce(in_requested_variant, '')), '');
    v_custom a_skd_report_variants%ROWTYPE;
    v_parent_base jsonb;
    v_resolved jsonb;
    v_is_wire boolean;
BEGIN
    out_is_custom := false;
    out_refresh_diags := '[]'::jsonb;

    -- 1. Built-in schema variant match first
    IF v_req IS NOT NULL AND EXISTS (
        SELECT 1 FROM jsonb_array_elements(coalesce(in_report.variants, '[]'::jsonb)) elem
         WHERE elem->>'name' = v_req
    ) THEN
        out_variant_name := v_req;
        out_base_variant := a_skd_get_base_variant(in_report, v_req);
        RETURN;
    END IF;

    -- 2. Custom user or shared variant in a_skd_report_variants
    IF v_req IS NOT NULL THEN
        SELECT * INTO v_custom
          FROM a_skd_report_variants v
         WHERE v.site = ctx.site
           AND v.report_code = in_report.report_code
           AND v.variant_key = v_req
           AND (v.owner_user_ref = ctx.current_user_ref OR v.is_shared)
         ORDER BY (v.owner_user_ref = ctx.current_user_ref) DESC, v.updated_at DESC
         LIMIT 1;
        IF FOUND THEN
            out_variant_name := v_custom.variant_key;
            out_is_custom := true;
            v_parent_base := a_skd_get_base_variant(in_report, v_custom.base_variant);
            DECLARE
                v_func_opts jsonb := a_skd_functional_options(ctx);
                v_c_dots text[];
                v_c_extra jsonb;
                v_c_err text;
                v_san_diags jsonb;
            BEGIN
                SELECT r.out_resolved, r.out_diagnostics, r.out_is_wire
                  INTO v_resolved, out_refresh_diags, v_is_wire
                  FROM a_skd_resolve_user_settings_wire(in_refs, in_report, v_parent_base, v_custom.settings, v_func_opts) r;
                SELECT s.out_variant, s.out_diags INTO v_parent_base, v_san_diags
                  FROM a_skd_sanitize_variant_for_functional_options(v_parent_base, in_report.public_fields, in_report.parameters, v_func_opts, true) s;
                v_c_dots := a_skd_collect_active_dot_paths(v_resolved);
                IF cardinality(v_c_dots) > 0 THEN
                    SELECT d.out_extra_public_fields, d.out_error INTO v_c_extra, v_c_err
                      FROM a_skd_build_deref_query(in_refs, '', in_report, v_c_dots) d;
                    IF v_c_err IS NULL AND jsonb_array_length(coalesce(v_c_extra, '[]'::jsonb)) > 0 THEN
                        in_report.public_fields := coalesce(in_report.public_fields, '[]'::jsonb) || v_c_extra;
                    END IF;
                END IF;
                out_base_variant := a_skd_merge_variant_settings(in_report, v_parent_base, v_resolved);
            END;
            RETURN;
        END IF;
    END IF;

    -- 3. Default built-in variant fallback
    out_variant_name := a_skd_resolve_variant_name(in_report, v_req);
    out_base_variant := a_skd_get_base_variant(in_report, out_variant_name);
END;
$$;
REVOKE ALL ON FUNCTION a_skd_resolve_effective_base_variant(text[], a_ctx, a_skd_report_map, text) FROM PUBLIC, r1_runtime;

DROP FUNCTION IF EXISTS a_skd_build_sanitized_plan(a_skd_report_map, text, jsonb, jsonb, bigint) CASCADE;
DROP FUNCTION IF EXISTS a_skd_build_sanitized_plan(a_skd_report_map, text, jsonb, jsonb, bigint, jsonb) CASCADE;
DROP FUNCTION IF EXISTS a_skd_build_sanitized_plan(a_skd_report_map, text, jsonb, jsonb, bigint, jsonb, jsonb) CASCADE;

CREATE OR REPLACE FUNCTION a_skd_build_sanitized_plan(
    in_report a_skd_report_map,
    in_variant_name text,
    in_variant jsonb,
    in_params jsonb,
    in_pg_version bigint,
    in_extra_variants jsonb DEFAULT '[]'::jsonb,
    in_functional_options jsonb DEFAULT '{}'::jsonb
) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE AS
$$
DECLARE
    v_hidden text[];
    v_pub_fields jsonb := '[]'::jsonb;
    v_f jsonb;
    v_f_name text;
    v_variants_meta jsonb := '[]'::jsonb;
    v_v jsonb;
    v_formulas jsonb := '[]'::jsonb;
    v_r jsonb;
    v_user_settings jsonb;
    v_eff_dto jsonb;
    v_safe_filters jsonb := '[]'::jsonb;
BEGIN
    SELECT coalesce(array_agg(x), ARRAY[]::text[]) INTO v_hidden
      FROM jsonb_array_elements_text(coalesce(in_report.hidden_fields, '[]'::jsonb) || coalesce(in_variant->'hiddenFields', '[]'::jsonb)) x;

    FOR v_f IN SELECT value FROM jsonb_array_elements(coalesce(in_report.public_fields, '[]'::jsonb))
    LOOP
        v_f_name := coalesce(v_f->>'dataPath', v_f->>'path', v_f->>'field');
        IF NOT (v_f_name = ANY(v_hidden)) AND NOT coalesce((v_f->>'isHiddenKey')::boolean, false)
           AND a_skd_is_enabled_by_options(v_f, in_functional_options) THEN
            IF jsonb_typeof(in_variant->'balanceConfig')='object'
                AND NOT coalesce((v_f->'role'->>'dimension')::boolean,false)
                AND v_f->'role'->>'periodNumber' IS NULL THEN
                v_f := v_f || jsonb_build_object('restrictions',
                    coalesce(nullif(v_f->'restrictions','null'),'{}') || '{"group":false}'::jsonb);
            END IF;
            -- Wave 2: explicitly publish `expandable` (strictly FALSE for md_union / embedded / non-ref)
            IF NOT (v_f ? 'expandable') THEN
                v_f := v_f || jsonb_build_object(
                    'expandable',
                    (
                        NOT coalesce((v_f->>'isUnion')::boolean, false)
                        AND NOT coalesce((v_f->>'isEmbedded')::boolean, false)
                        AND coalesce(v_f->>'valueRole', '') NOT IN ('attr_ref_union', 'attr_scalar_ref_union', 'attr_memory')
                        AND nullif(btrim(coalesce(v_f->>'valueTypeHexId', '')), '') IS NOT NULL
                    )
                );
            END IF;
            v_pub_fields := v_pub_fields || jsonb_build_array(v_f);
        END IF;
    END LOOP;

    FOR v_v IN SELECT value FROM jsonb_array_elements(coalesce(in_report.variants, '[]'::jsonb))
    LOOP
        v_variants_meta := v_variants_meta || jsonb_build_array(jsonb_build_object(
            'name', v_v->>'name',
            'variantKey', v_v->>'name',
            'presentation', coalesce(v_v->>'presentation', v_v->>'name'),
            'source', 'schema',
            'isShared', true,
            'isOwner', false
        ));
    END LOOP;
    IF jsonb_typeof(in_extra_variants) = 'array' AND jsonb_array_length(in_extra_variants) > 0 THEN
        v_variants_meta := v_variants_meta || in_extra_variants;
    END IF;

    FOR v_r IN SELECT value FROM jsonb_array_elements(coalesce(in_variant->'shownResources',in_variant->'resources', '[]'::jsonb))
    LOOP
        v_formulas := v_formulas || jsonb_build_array(jsonb_build_object(
            'dataPath', coalesce(v_r->>'dataPath', v_r->>'name'),
            'expression', coalesce(v_r->>'expression', ''),
            'title', coalesce(v_r->>'title', v_r->>'name'),
            'scope', '*',
            'scopeKind', 'universal'
        ) || CASE WHEN jsonb_typeof(v_r->'appearance') = 'object' THEN jsonb_build_object('appearance', v_r->'appearance') ELSE '{}'::jsonb END);
    END LOOP;

    v_user_settings := a_skd_extract_user_settings_catalog(in_report, in_variant);
    -- UNF-SKD-04: Filter userSettings items bound to disabled functional options
    IF in_functional_options IS NOT NULL AND in_functional_options <> '{}'::jsonb AND jsonb_typeof(v_user_settings) = 'array' THEN
        SELECT coalesce(jsonb_agg(u), '[]'::jsonb)
          INTO v_user_settings
          FROM jsonb_array_elements(v_user_settings) u
         WHERE (
             u->>'kind' <> 'parameter'
             OR NOT EXISTS (
                 SELECT 1 FROM jsonb_array_elements(coalesce(in_report.parameters, '[]'::jsonb)) p
                  WHERE p->>'name' = u->>'paramName'
                    AND NOT a_skd_is_enabled_by_options(p, in_functional_options)
             )
         )
         AND (
             u->>'kind' <> 'filter_item'
             OR NOT EXISTS (
                 SELECT 1 FROM jsonb_array_elements(coalesce(in_report.public_fields, '[]'::jsonb)) pf
                  WHERE coalesce(pf->>'dataPath', pf->>'field') = u->>'fieldPath'
                    AND NOT a_skd_is_enabled_by_options(pf, in_functional_options)
             )
         );
    END IF;
    v_eff_dto := a_skd_build_effective_settings_dto(in_variant);
    -- Never expose inaccessible filter items in client-facing effectiveSettings DTO!
    IF jsonb_typeof(v_eff_dto->'filter') = 'array' THEN
        SELECT coalesce(jsonb_agg(f), '[]'::jsonb)
          INTO v_safe_filters
          FROM jsonb_array_elements(v_eff_dto->'filter') f
         WHERE lower(coalesce(f->>'viewMode', 'normal')) <> 'inaccessible';
        v_eff_dto := jsonb_set(v_eff_dto, '{filter}', v_safe_filters);
    END IF;
    -- SKB-08: Never expose conditional appearance rules whose filters reference hidden fields!
    IF jsonb_typeof(v_eff_dto->'appearance') = 'array' AND cardinality(v_hidden) > 0 THEN
        DECLARE
            v_safe_app jsonb := '[]'::jsonb;
            v_app_rule jsonb;
        BEGIN
            FOR v_app_rule IN SELECT value FROM jsonb_array_elements(v_eff_dto->'appearance') LOOP
                IF NOT (a_skd_filter_fields(v_app_rule->'filter') && v_hidden) THEN
                    v_safe_app := v_safe_app || jsonb_build_array(v_app_rule);
                END IF;
            END LOOP;
            v_eff_dto := jsonb_set(v_eff_dto, '{appearance}', v_safe_app);
        END;
    END IF;

    -- Explicitly NO querySql, NO hidden keys, NO inaccessible items, NO internal balance calculation dump!
    RETURN jsonb_build_object(
        'reportCode', in_report.report_code,
        'reportTypeCode', in_report.type_code,
        'reportName', in_report.report_name,
        'variantName', in_variant_name,
        'schemaVersion', in_pg_version,
        'fields', v_pub_fields,
        'balanceRole', in_variant->>'balanceRole',
        'parameterDefs', coalesce((
            SELECT jsonb_agg(p)
              FROM jsonb_array_elements(coalesce(in_report.parameters, '[]'::jsonb)) p
             WHERE NOT coalesce((p->>'useRestriction')::boolean, false)
               AND lower(coalesce(p->>'viewMode', 'auto')) <> 'inaccessible'
               AND a_skd_is_enabled_by_options(p, in_functional_options)
        ), '[]'::jsonb),
        'functionalOptions', coalesce(in_functional_options, '{}'::jsonb),
        'userSettings', v_user_settings,
        'parameters', a_skd_typed_parameters(in_report,in_params),
        'fixedFilters', coalesce(in_report.fixed_settings->'filter', '[]'::jsonb),
        'formulas', v_formulas,
        'structure', coalesce(in_variant->'structure', '[]'::jsonb),
        'templates', coalesce(
            CASE WHEN jsonb_typeof(in_variant->'templateBindings') = 'array' THEN in_variant->'templateBindings' ELSE in_report.templates END,
            '[]'::jsonb
        ),
        'lockedParameters', coalesce(in_variant->'lockedParameters', '[]'::jsonb),
        'joins', coalesce(in_variant->'joins', '[]'::jsonb),
        'filterScopes', coalesce(in_variant->'filterScopes', '[]'::jsonb),
        'variants', v_variants_meta,
        'rowLimit', in_report.row_limit,
        'detailMode', coalesce(in_variant->>'detailMode', 'records'),
        'includeDetails', coalesce((in_variant->>'includeDetails')::boolean, true),
        'showGrandTotal', coalesce((in_variant->>'showGrandTotal')::boolean,true),
        'totalsPlacement', coalesce(in_variant->>'totalsPlacement', 'begin'),
        'diagnostics', coalesce(in_variant->'diagnostics', '[]'::jsonb),
        'effectiveSettings', v_eff_dto
    );
END;
$$;
REVOKE ALL ON FUNCTION a_skd_build_sanitized_plan(a_skd_report_map, text, jsonb, jsonb, bigint, jsonb, jsonb) FROM PUBLIC, r1_runtime;

CREATE OR REPLACE FUNCTION a_skd_sort_rows(in_rows jsonb, in_order jsonb)
RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE AS
$$
DECLARE
    v_sql text;
    v_ord_item jsonb;
    v_field text;
    v_dir text;
    v_clauses text[] := ARRAY[]::text[];
    v_out jsonb;
BEGIN
    IF in_rows IS NULL OR jsonb_typeof(in_rows) <> 'array' OR jsonb_array_length(in_rows) <= 1 THEN
        RETURN coalesce(in_rows, '[]'::jsonb);
    END IF;
    IF in_order IS NULL OR jsonb_typeof(in_order) <> 'array' OR jsonb_array_length(in_order) = 0 THEN
        RETURN in_rows;
    END IF;
    FOR v_ord_item IN SELECT value FROM jsonb_array_elements(in_order)
    LOOP
        v_field := btrim(coalesce(v_ord_item->>'field', ''));
        IF v_field = '' THEN CONTINUE; END IF;
        v_dir := CASE WHEN lower(coalesce(v_ord_item->>'dir', 'asc')) = 'desc' THEN 'DESC' ELSE 'ASC' END;
        v_clauses := array_append(
            v_clauses,
            format(
                'a_skd_json_to_numeric(elem->%L) %s NULLS LAST, a_skd_filter_scalar(elem->%L) %s NULLS LAST',
                v_field, v_dir, v_field, v_dir
            )
        );
    END LOOP;
    IF cardinality(v_clauses) = 0 THEN
        RETURN in_rows;
    END IF;
    v_sql := format(
        'SELECT coalesce(jsonb_agg(elem ORDER BY %s), ''[]''::jsonb) FROM jsonb_array_elements($1) AS elem',
        array_to_string(v_clauses, ', ')
    );
    EXECUTE v_sql INTO v_out USING in_rows;
    RETURN v_out;
END;
$$;
REVOKE ALL ON FUNCTION a_skd_sort_rows(jsonb, jsonb) FROM PUBLIC, r1_runtime;

CREATE OR REPLACE FUNCTION a_skd_sort_group_keys(in_keys text[], in_kind text, in_dir text)
RETURNS text[]
LANGUAGE plpgsql IMMUTABLE AS
$$
DECLARE
    v_out text[];
BEGIN
    IF in_keys IS NULL OR cardinality(in_keys) <= 1 THEN
        RETURN coalesce(in_keys, ARRAY[]::text[]);
    END IF;
    IF in_kind IN ('decimal', 'integer') THEN
        IF lower(coalesce(in_dir, 'asc')) = 'desc' THEN
            SELECT array_agg(k ORDER BY (CASE WHEN pg_input_is_valid(k, 'numeric') THEN k::numeric ELSE NULL END) DESC NULLS LAST, k DESC)
              INTO v_out FROM unnest(in_keys) k;
        ELSE
            SELECT array_agg(k ORDER BY (CASE WHEN pg_input_is_valid(k, 'numeric') THEN k::numeric ELSE NULL END) ASC NULLS LAST, k ASC)
              INTO v_out FROM unnest(in_keys) k;
        END IF;
    ELSE
        IF lower(coalesce(in_dir, 'asc')) = 'desc' THEN
            SELECT array_agg(k ORDER BY k DESC NULLS LAST) INTO v_out FROM unnest(in_keys) k;
        ELSE
            SELECT array_agg(k ORDER BY k ASC NULLS LAST) INTO v_out FROM unnest(in_keys) k;
        END IF;
    END IF;
    RETURN coalesce(v_out, ARRAY[]::text[]);
END;
$$;
REVOKE ALL ON FUNCTION a_skd_sort_group_keys(text[], text, text) FROM PUBLIC, r1_runtime;

DROP FUNCTION IF EXISTS a_skd_mint_action_token(text, a_site_ref, a_auth_user_uuid, text, bigint, text, jsonb, jsonb, jsonb, text, jsonb, jsonb, timestamptz) CASCADE;
CREATE OR REPLACE FUNCTION a_skd_mint_action_token(
    in_result_id text,
    in_site a_site_ref,
    in_user_ref a_auth_user_uuid,
    in_report_code text,
    in_schema_version bigint,
    in_kind text,
    in_context_keys jsonb,
    in_row_axis jsonb,
    in_col_axis jsonb,
    in_resource_field text,
    in_record_key jsonb,
    in_allowed_targets jsonb,
    in_expires timestamptz,
    in_drill_fields jsonb DEFAULT '[]'::jsonb,
    in_reference_guid text DEFAULT NULL
) RETURNS text
LANGUAGE plpgsql AS
$$
DECLARE
    v_tok text := a_skd_new_opaque_token('skd_');
BEGIN
    INSERT INTO a_skd_result_action (
        action_token, result_id, site, user_ref, source_report_code, schema_version,
        action_kind, context_keys, row_axis_keys, col_axis_keys, resource_field, record_key,
        drill_fields, reference_guid, allowed_targets, expires_at
    ) VALUES (
        v_tok, in_result_id, in_site, in_user_ref, in_report_code, in_schema_version,
        in_kind, coalesce(in_context_keys, '{}'::jsonb), in_row_axis, in_col_axis, in_resource_field, in_record_key,
        coalesce(in_drill_fields, '[]'::jsonb), in_reference_guid, coalesce(in_allowed_targets, '[]'::jsonb), in_expires
    );
    RETURN v_tok;
END;
$$;
REVOKE ALL ON FUNCTION a_skd_mint_action_token(text, a_site_ref, a_auth_user_uuid, text, bigint, text, jsonb, jsonb, jsonb, text, jsonb, jsonb, timestamptz, jsonb, text) FROM PUBLIC, r1_runtime;

-- Compute visible header columns honoring selection, hidden fields, and active resources.
CREATE OR REPLACE FUNCTION a_skd_compute_visible_columns(
    in_report a_skd_report_map,
    in_variant jsonb,
    in_hidden text[]
) RETURNS text[]
LANGUAGE plpgsql IMMUTABLE AS
$$
DECLARE
    v_cols text[] := ARRAY[]::text[];
    v_c text;
    v_r jsonb;
    v_pf jsonb;
    v_group_f text;
BEGIN
    IF jsonb_typeof(in_variant->'selection') = 'array' AND jsonb_array_length(in_variant->'selection') > 0 THEN
        FOR v_c IN SELECT jsonb_array_elements_text(in_variant->'selection')
        LOOP
            IF NOT (v_c = ANY(in_hidden)) AND NOT (v_c = ANY(v_cols)) THEN
                v_cols := array_append(v_cols, v_c);
            END IF;
        END LOOP;
    ELSE
        FOR v_pf IN SELECT value FROM jsonb_array_elements(coalesce(in_report.public_fields, '[]'::jsonb))
        LOOP
            v_c := coalesce(v_pf->>'dataPath', v_pf->>'path', v_pf->>'field');
            IF v_c IS NOT NULL AND NOT (v_c = ANY(in_hidden)) AND NOT coalesce((v_pf->>'isHiddenKey')::boolean, false)
               AND NOT (v_c = ANY(v_cols)) THEN
                v_cols := array_append(v_cols, v_c);
            END IF;
        END LOOP;
    END IF;

    -- Ensure group fields are visible when grouped
    IF jsonb_typeof(in_variant->'groupFields') = 'array' THEN
        FOR v_group_f IN SELECT jsonb_array_elements_text(in_variant->'groupFields')
        LOOP
            IF NOT (v_group_f = ANY(in_hidden)) AND NOT (v_group_f = ANY(v_cols)) THEN
                v_cols := array_prepend(v_group_f, v_cols);
            END IF;
        END LOOP;
    END IF;

    -- Ensure calculated / active resources are always included in header columns
    IF jsonb_typeof(in_variant->'resources') = 'array' THEN
        FOR v_r IN SELECT value FROM jsonb_array_elements(in_variant->'resources')
        LOOP
            v_c := coalesce(v_r->>'name', v_r->>'dataPath');
            IF v_c IS NOT NULL AND NOT (v_c = ANY(in_hidden)) AND NOT (v_c = ANY(v_cols)) THEN
                v_cols := array_append(v_cols, v_c);
            END IF;
        END LOOP;
    END IF;

    RETURN v_cols;
END;
$$;
REVOKE ALL ON FUNCTION a_skd_compute_visible_columns(a_skd_report_map, jsonb, text[]) FROM PUBLIC, r1_runtime;

-- ---------------------------------------------------------------------------
-- Wave 5 Helpers: Server-side Conditional Appearance (SKB-08), Hierarchy Grouping &
-- Multi-Dataset Engine (DataSetUnion / DataSetLinks / DataSetObject) (SKB-13)
-- ---------------------------------------------------------------------------

-- SKB-08 + SKV-07: Evaluate Conditional Appearance rules against FULL pre-sanitization row
-- (including hidden fields & auto-joined dot-walk fields). Returns ONLY computed styles, NEVER hidden values!
DROP FUNCTION IF EXISTS a_skd_eval_server_appearance(jsonb, jsonb) CASCADE;
CREATE OR REPLACE FUNCTION a_skd_eval_server_appearance(
    in_full_row jsonb,
    in_rules jsonb,
    in_params jsonb DEFAULT '{}'::jsonb
) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE AS
$$
DECLARE
    v_out jsonb := '{}'::jsonb;
    v_rule jsonb;
    v_style jsonb;
    v_fields jsonb;
    v_target text;
BEGIN
    IF in_full_row IS NULL OR in_rules IS NULL
       OR jsonb_typeof(in_rules) <> 'array' OR jsonb_array_length(in_rules) = 0 THEN
        RETURN '{}'::jsonb;
    END IF;
    FOR v_rule IN SELECT value FROM jsonb_array_elements(in_rules) LOOP
        IF jsonb_typeof(v_rule) <> 'object' THEN CONTINUE; END IF;
        IF coalesce((v_rule->>'use')::boolean, true) = false THEN CONTINUE; END IF;
        v_style := v_rule->'style';
        IF jsonb_typeof(v_style) <> 'object' OR v_style = '{}'::jsonb THEN CONTINUE; END IF;
        IF NOT a_skd_row_matches_filters(in_full_row, v_rule->'filter', in_params) THEN CONTINUE; END IF;
        v_fields := v_rule->'fields';
        IF v_fields IS NULL OR jsonb_typeof(v_fields) <> 'array' OR jsonb_array_length(v_fields) = 0 THEN
            v_out := jsonb_set(v_out, ARRAY['*'], coalesce(v_out->'*', '{}'::jsonb) || v_style, true);
        ELSE
            FOR v_target IN SELECT jsonb_array_elements_text(v_fields) LOOP
                IF coalesce(v_target, '') <> '' THEN
                    v_out := jsonb_set(v_out, ARRAY[v_target], coalesce(v_out->v_target, '{}'::jsonb) || v_style, true);
                END IF;
            END LOOP;
        END IF;
    END LOOP;
    RETURN v_out;
END;
$$;
REVOKE ALL ON FUNCTION a_skd_eval_server_appearance(jsonb, jsonb, jsonb) FROM PUBLIC, r1_runtime;

-- Enrich a group's cell values with single-valued attributes (including hidden / dot-walk fields)
-- from member rows ONLY for server-side Conditional Appearance evaluation (never emitted in values!).
CREATE OR REPLACE FUNCTION a_skd_enrich_group_appearance_row(
    in_cell_vals jsonb,
    in_sub_rows jsonb
) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE AS
$$
DECLARE
    v_row jsonb := coalesce(in_cell_vals, '{}'::jsonb);
    v_first jsonb;
    v_k text;
    v_distinct_cnt int;
BEGIN
    IF in_sub_rows IS NULL OR jsonb_typeof(in_sub_rows) <> 'array' OR jsonb_array_length(in_sub_rows) = 0 THEN
        RETURN v_row;
    END IF;
    v_first := in_sub_rows->0;
    IF jsonb_typeof(v_first) <> 'object' THEN RETURN v_row; END IF;
    FOR v_k IN SELECT jsonb_object_keys(v_first) LOOP
        IF v_row ? v_k THEN CONTINUE; END IF;
        SELECT count(DISTINCT a_skd_filter_scalar(r->v_k))
          INTO v_distinct_cnt
          FROM jsonb_array_elements(in_sub_rows) r;
        IF v_distinct_cnt <= 1 THEN
            v_row := v_row || jsonb_build_object(v_k, v_first->v_k);
        END IF;
    END LOOP;
    RETURN v_row;
END;
$$;
REVOKE ALL ON FUNCTION a_skd_enrich_group_appearance_row(jsonb, jsonb) FROM PUBLIC, r1_runtime;

-- SKB-13 + SKV-04: Resolve hierarchy parent map for a group field:
-- 1) explicit hierarchyParents map, 2) inline hierarchyParentFields (O(N) jsonb_object_agg + EmptyRef normalization),
-- 3) targeted WITH RECURSIVE ancestor lookup via a_type_map under a_execute_rls_skd_query (O(K), is_group$ + is_folder$ fallback, EmptyRef -> NULL)!
DROP FUNCTION IF EXISTS a_skd_resolve_hierarchy_parents(text, jsonb, jsonb, a_skd_report_map);
CREATE OR REPLACE FUNCTION a_skd_resolve_hierarchy_parents(
    in_refs text[],
    in_field text,
    in_rows jsonb,
    in_variant jsonb,
    in_report a_skd_report_map
) RETURNS jsonb
LANGUAGE plpgsql STABLE AS
$$
DECLARE
    c_empty_ref_max CONSTANT uuid := '00000000-0000-0000-0000-00000000ffff'::uuid;
    v_map jsonb := coalesce(in_variant->'hierarchyParents'->in_field, '{}'::jsonb);
    v_pfield text := nullif(btrim(coalesce(in_variant->'hierarchyParentFields'->>in_field, '')), '');
    v_pf jsonb;
    v_hex_id text;
    v_tbl text;
    v_has_parent boolean;
    v_has_desc boolean;
    v_has_group boolean;
    v_has_folder boolean;
    v_seed_ids jsonb;
    v_desc_t text;
    v_desc_p text;
    v_grp_t text;
    v_grp_p text;
    v_sql text;
    v_exec jsonb;
    v_schema text := current_schema();
BEGIN
    IF v_pfield IS NOT NULL AND jsonb_typeof(in_rows) = 'array' AND jsonb_array_length(in_rows) > 0 THEN
        SELECT v_map || coalesce(jsonb_object_agg(k, jsonb_build_object('parent', p)), '{}'::jsonb)
          INTO v_map
          FROM (
              SELECT DISTINCT ON (k) k,
                     CASE
                         WHEN p IS NULL THEN NULL
                         WHEN pg_input_is_valid(p, 'uuid') AND p::uuid <= c_empty_ref_max THEN NULL
                         ELSE p
                     END AS p
                FROM (
                    SELECT nullif(a_skd_filter_scalar(r->in_field), '') AS k,
                           nullif(a_skd_filter_scalar(r->v_pfield), '') AS p
                      FROM jsonb_array_elements(in_rows) r
                ) raw_kv
               WHERE k IS NOT NULL AND NOT (v_map ? k)
          ) dedup;
    END IF;
    IF v_map <> '{}'::jsonb THEN
        RETURN v_map;
    END IF;

    -- SKV-04: Targeted ancestor WITH RECURSIVE under RLS ONLY for distinct UUID keys present in in_rows!
    SELECT pf INTO v_pf
      FROM jsonb_array_elements(coalesce(in_report.public_fields, '[]'::jsonb)) pf
     WHERE coalesce(pf->>'dataPath', pf->>'path', pf->>'field') = in_field
     LIMIT 1;
    v_hex_id := nullif(btrim(coalesce(v_pf->>'valueTypeHexId', '')), '');
    IF v_hex_id IS NOT NULL AND to_regclass(format('%I.a_type_map', v_schema)) IS NOT NULL THEN
        EXECUTE format(
            'SELECT type_name FROM %I.a_type_map WHERE id = ANY($2) AND (id = $1 OR (length($1) = 4 AND id = ''1'' || $1)) AND t_typ = ''t'' LIMIT 1',
            v_schema
        ) INTO v_tbl USING v_hex_id, in_refs;
        IF v_tbl IS NULL THEN
            RAISE SQLSTATE 'P2001' USING MESSAGE='Hierarchy is unavailable on this site.';
        ELSE
            SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = v_schema AND table_name = v_tbl AND column_name = 'parent$'),
                   EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = v_schema AND table_name = v_tbl AND column_name = 'description$'),
                   EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = v_schema AND table_name = v_tbl AND column_name = 'is_group$'),
                   EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = v_schema AND table_name = v_tbl AND column_name = 'is_folder$')
              INTO v_has_parent, v_has_desc, v_has_group, v_has_folder;
            IF v_has_parent THEN
                SELECT coalesce(jsonb_agg(DISTINCT v), '[]'::jsonb) INTO v_seed_ids
                  FROM (
                      SELECT nullif(a_skd_filter_scalar(r->in_field), '') AS v
                        FROM jsonb_array_elements(coalesce(in_rows, '[]'::jsonb)) r
                  ) s
                 WHERE v IS NOT NULL
                   AND pg_input_is_valid(v, 'uuid')
                   AND v::uuid > c_empty_ref_max;
                IF jsonb_array_length(v_seed_ids) = 0 THEN
                    RETURN '{}'::jsonb;
                END IF;
                v_desc_t := CASE WHEN v_has_desc THEN 't.description$::text' ELSE 't.ref$::text' END;
                v_desc_p := CASE WHEN v_has_desc THEN 'p.description$::text' ELSE 'p.ref$::text' END;
                v_grp_t := CASE WHEN v_has_group THEN 'coalesce(t.is_group$, false)' WHEN v_has_folder THEN 'coalesce(t.is_folder$, false)' ELSE 'false' END;
                v_grp_p := CASE WHEN v_has_group THEN 'coalesce(p.is_group$, false)' WHEN v_has_folder THEN 'coalesce(p.is_folder$, false)' ELSE 'false' END;
                v_sql := format($hsql$
                    WITH RECURSIVE anc(id, parent, title, is_folder, depth) AS (
                        SELECT t.ref$::text,
                               CASE WHEN t.parent$ IS NULL OR t.parent$::uuid <= '00000000-0000-0000-0000-00000000ffff'::uuid THEN NULL ELSE t.parent$::text END,
                               %s,
                               %s,
                               0
                          FROM %I t
                         WHERE t.ref$::uuid = ANY(ARRAY(SELECT jsonb_array_elements_text($1->'seed_ids')::uuid))
                        UNION
                        SELECT p.ref$::text,
                               CASE WHEN p.parent$ IS NULL OR p.parent$::uuid <= '00000000-0000-0000-0000-00000000ffff'::uuid THEN NULL ELSE p.parent$::text END,
                               %s,
                               %s,
                               a.depth + 1
                          FROM %I p
                          JOIN anc a ON p.ref$::text = a.parent
                         WHERE a.parent IS NOT NULL AND a.depth < 32
                    )
                    SELECT DISTINCT ON (id) id, parent, title, is_folder
                      FROM anc
                     ORDER BY id, depth
                $hsql$, v_desc_t, v_grp_t, v_tbl, v_desc_p, v_grp_p, v_tbl);
                v_exec := a_execute_rls_skd_query(v_sql, v_schema, jsonb_build_object('seed_ids', v_seed_ids), 200000, 1);
                IF (v_exec->>'overflow')::boolean THEN
                    RAISE SQLSTATE 'P2001' USING MESSAGE='Hierarchy exceeds the limit of 200000 rows.';
                END IF;
                SELECT coalesce(jsonb_object_agg(
                    r->>'id',
                    jsonb_build_object(
                        'parent', nullif(r->>'parent', ''),
                        'title', nullif(r->>'title', ''),
                        'isFolder', coalesce((r->>'is_folder')::boolean, false)
                    )
                ), '{}'::jsonb) INTO v_map
                  FROM jsonb_array_elements(coalesce(v_exec->'rows', '[]'::jsonb)) r
                 WHERE nullif(r->>'id', '') IS NOT NULL;
            END IF;
        END IF;
    END IF;
    RETURN v_map;
END;
$$;
REVOKE ALL ON FUNCTION a_skd_resolve_hierarchy_parents(text[], text, jsonb, jsonb, a_skd_report_map) FROM PUBLIC, r1_runtime;

-- SKV-07: Expand in_hierarchy / not_in_hierarchy / in_list_by_hierarchy / not_in_list_by_hierarchy
-- filters using targeted RLS WITH RECURSIVE (or a_accounting_account_tree for chart of accounts)
-- BEFORE row-level filtering and server-side Conditional Appearance evaluation!
DROP FUNCTION IF EXISTS a_skd_expand_hierarchy_filters(jsonb, jsonb, jsonb, jsonb);
CREATE OR REPLACE FUNCTION a_skd_expand_hierarchy_filters(
    in_refs text[],
    in_filters jsonb,
    in_public_fields jsonb,
    in_variant jsonb DEFAULT '{}'::jsonb,
    in_params jsonb DEFAULT '{}'::jsonb
) RETURNS jsonb
LANGUAGE plpgsql STABLE AS
$$
DECLARE
    c_empty_ref_max CONSTANT uuid := '00000000-0000-0000-0000-00000000ffff'::uuid;
    v_out jsonb := '[]'::jsonb;
    v_flt jsonb;
    v_op text;
    v_field text;
    v_param_name text;
    v_raw_val jsonb;
    v_roots jsonb;
    v_uuid_roots jsonb;
    v_expanded jsonb;
    v_pf jsonb;
    v_hex_id text;
    v_tbl text;
    v_tbl_typ text;
    v_tbl_id text;
    v_has_parent boolean;
    v_sql text;
    v_exec jsonb;
    v_hmap jsonb;
    v_schema text := current_schema();
BEGIN
    IF in_filters IS NULL OR jsonb_typeof(in_filters) <> 'array' OR jsonb_array_length(in_filters) = 0 THEN
        RETURN coalesce(in_filters, '[]'::jsonb);
    END IF;

    FOR v_flt IN SELECT value FROM jsonb_array_elements(in_filters) LOOP
        IF jsonb_typeof(v_flt) <> 'object' OR coalesce((v_flt->>'use')::boolean, true) = false THEN
            v_out := v_out || jsonb_build_array(v_flt);
            CONTINUE;
        END IF;
        IF v_flt->>'kind' = 'group' THEN
            v_out := v_out || jsonb_build_array(
                jsonb_set(v_flt, '{items}', a_skd_expand_hierarchy_filters(in_refs, v_flt->'items', in_public_fields, in_variant, in_params))
            );
            CONTINUE;
        END IF;

        v_op := coalesce(nullif(btrim(v_flt->>'op'), ''), 'eq');
        IF v_op NOT IN ('in_hierarchy', 'not_in_hierarchy', 'in_list_by_hierarchy', 'not_in_list_by_hierarchy') THEN
            v_out := v_out || jsonb_build_array(v_flt);
            CONTINUE;
        END IF;

        v_field := btrim(coalesce(v_flt->>'field', ''));
        v_param_name := nullif(btrim(coalesce(v_flt->>'paramName', '')), '');
        v_raw_val := CASE WHEN v_param_name IS NOT NULL THEN coalesce(in_params->v_param_name, 'null'::jsonb) ELSE v_flt->'value' END;
        SELECT coalesce(jsonb_agg(DISTINCT v), '[]'::jsonb) INTO v_roots
          FROM (
              SELECT nullif(a_skd_filter_scalar(e), '') AS v
                FROM jsonb_array_elements(
                    CASE WHEN jsonb_typeof(v_raw_val) = 'array' THEN v_raw_val ELSE jsonb_build_array(v_raw_val) END
                ) e
          ) s
         WHERE v IS NOT NULL;

        v_expanded := v_roots;
        v_hmap := coalesce(in_variant->'hierarchyParents'->v_field, '{}'::jsonb);

        IF jsonb_array_length(v_roots) > 0 THEN
            -- 1. Try published metadata table under RLS (and a_accounting_account_tree for md_chart_of_accounts)
            SELECT pf INTO v_pf
              FROM jsonb_array_elements(coalesce(in_public_fields, '[]'::jsonb)) pf
             WHERE coalesce(pf->>'dataPath', pf->>'path', pf->>'field') = v_field
             LIMIT 1;
            v_hex_id := nullif(btrim(coalesce(v_pf->>'valueTypeHexId', '')), '');
            SELECT coalesce(jsonb_agg(DISTINCT r), '[]'::jsonb) INTO v_uuid_roots
              FROM jsonb_array_elements_text(v_roots) r
             WHERE pg_input_is_valid(r, 'uuid') AND r::uuid > c_empty_ref_max;

            IF v_hex_id IS NOT NULL AND jsonb_array_length(v_uuid_roots) > 0
               AND to_regclass(format('%I.a_type_map', v_schema)) IS NOT NULL THEN
                v_tbl := NULL;
                v_tbl_typ := NULL;
                v_tbl_id := NULL;
                EXECUTE format(
                    'SELECT id, type_name, typ::text FROM %I.a_type_map WHERE id = ANY($2) AND (id = $1 OR (length($1) = 4 AND id = ''1'' || $1)) AND t_typ = ''t'' LIMIT 1',
                    v_schema
                ) INTO v_tbl_id, v_tbl, v_tbl_typ USING v_hex_id, in_refs;

                IF v_tbl IS NULL THEN
                    RAISE SQLSTATE 'P2001' USING MESSAGE='Hierarchy is unavailable on this site.';
                ELSE
                    -- Chart of Accounts fast path via a_accounting_account_tree intersected with RLS-visible rows
                    IF v_tbl_typ = 'md_chart_of_accounts'
                       AND to_regprocedure(format('%I.a_accounting_account_tree(text,uuid[])', v_schema)) IS NOT NULL
                       AND to_regclass(format('%I.a_accounting_account_meta', v_schema)) IS NOT NULL THEN
                        v_sql := format($coasql$
                            SELECT DISTINCT t.ref$::text AS id
                              FROM %I t
                              JOIN a_accounting_account_tree(%L, ARRAY(SELECT jsonb_array_elements_text($1->'roots')::uuid)) atree
                                ON t.ref$::uuid = atree.account_ref
                        $coasql$, v_tbl, v_tbl_id);
                        v_exec := a_execute_rls_skd_query(v_sql, v_schema, jsonb_build_object('roots', v_uuid_roots), 200000, 1);
                        IF (v_exec->>'overflow')::boolean THEN
                            RAISE SQLSTATE 'P2001' USING MESSAGE='Hierarchy exceeds the limit of 200000 rows.';
                        END IF;
                        SELECT coalesce(jsonb_agg(DISTINCT r->>'id'), '[]'::jsonb) INTO v_expanded
                          FROM jsonb_array_elements(v_exec->'rows') r
                         WHERE nullif(r->>'id', '') IS NOT NULL;
                    ELSE
                        -- General hierarchical table WITH RECURSIVE descendant closure under RLS
                        SELECT EXISTS (
                            SELECT 1 FROM information_schema.columns
                             WHERE table_schema = v_schema AND table_name = v_tbl AND column_name = 'parent$'
                        ) INTO v_has_parent;
                        IF v_has_parent THEN
                            v_sql := format($dsql$
                                WITH RECURSIVE desc_tree(id, depth) AS (
                                    SELECT t.ref$::text, 0
                                      FROM %I t
                                     WHERE t.ref$::uuid = ANY(ARRAY(SELECT jsonb_array_elements_text($1->'roots')::uuid))
                                    UNION
                                    SELECT c.ref$::text, dt.depth + 1
                                      FROM %I c
                                      JOIN desc_tree dt ON c.parent$::text = dt.id
                                     WHERE c.parent$ IS NOT NULL
                                       AND c.parent$::uuid > '00000000-0000-0000-0000-00000000ffff'::uuid
                                       AND dt.depth < 32
                                )
                                SELECT DISTINCT id FROM desc_tree
                            $dsql$, v_tbl, v_tbl);
                            v_exec := a_execute_rls_skd_query(v_sql, v_schema, jsonb_build_object('roots', v_uuid_roots), 200000, 1);
                            IF (v_exec->>'overflow')::boolean THEN
                                RAISE SQLSTATE 'P2001' USING MESSAGE='Hierarchy exceeds the limit of 200000 rows.';
                            END IF;
                            SELECT coalesce(jsonb_agg(DISTINCT r->>'id'), '[]'::jsonb) INTO v_expanded
                              FROM jsonb_array_elements(coalesce(v_exec->'rows', '[]'::jsonb)) r
                             WHERE nullif(r->>'id', '') IS NOT NULL;
                        END IF;
                    END IF;
                END IF;
            ELSIF v_hmap <> '{}'::jsonb THEN
                -- 2. Explicit hierarchyParents map fallback (synthetic / non-table trees)
                WITH RECURSIVE desc_map(id, depth) AS (
                    SELECT r, 0 FROM jsonb_array_elements_text(v_roots) r
                    UNION
                    SELECT e.key, dm.depth + 1
                      FROM jsonb_each(v_hmap) e
                      JOIN desc_map dm ON nullif(e.value->>'parent', '') = dm.id
                     WHERE dm.depth < 32
                )
                SELECT coalesce(jsonb_agg(DISTINCT id), '[]'::jsonb) INTO v_expanded FROM desc_map;
            END IF;
        END IF;

        v_out := v_out || jsonb_build_array(v_flt || jsonb_build_object('_expandedHierarchy', coalesce(v_expanded, '[]'::jsonb)));
    END LOOP;

    RETURN v_out;
END;
$$;
REVOKE ALL ON FUNCTION a_skd_expand_hierarchy_filters(text[], jsonb, jsonb, jsonb, jsonb) FROM PUBLIC, r1_runtime;

-- SKV-05: Batch dot-walk enrichment for Multi-Dataset rows (DataSetUnion / DataSetLinks / DataSetObject)
-- Reuses a_skd_build_deref_query + a_execute_rls_skd_query ONLY for distinct non-null ref keys -> O(N + K) under RLS!
DROP FUNCTION IF EXISTS a_skd_enrich_rows_with_dot_paths(jsonb, a_skd_report_map, text[]);
CREATE OR REPLACE FUNCTION a_skd_enrich_rows_with_dot_paths(
    in_refs text[],
    in_rows jsonb,
    in_report a_skd_report_map,
    in_dot_paths text[],
    OUT out_rows jsonb,
    OUT out_extra_public_fields jsonb,
    OUT out_join_plan jsonb,
    OUT out_error text
)
LANGUAGE plpgsql STABLE AS
$$
DECLARE
    v_root_col text;
    v_sub_paths text[];
    v_sub_nulls jsonb;
    v_keys jsonb;
    v_base_sql text;
    v_lookup_sql text;
    v_exec jsonb;
    v_lookup_map jsonb;
BEGIN
    out_rows := coalesce(in_rows, '[]'::jsonb);
    out_extra_public_fields := '[]'::jsonb;
    out_join_plan := '[]'::jsonb;
    out_error := NULL;

    IF in_dot_paths IS NULL OR cardinality(in_dot_paths) = 0 THEN
        RETURN;
    END IF;

    -- Validate all dot-walk paths upfront (enforces md_union / embedded / hidden prohibitions!)
    SELECT d.out_extra_public_fields, d.out_join_plan, d.out_error
      INTO out_extra_public_fields, out_join_plan, out_error
      FROM a_skd_build_deref_query(in_refs, '', in_report, in_dot_paths) d;
    IF out_error IS NOT NULL THEN
        RETURN;
    END IF;

    IF jsonb_typeof(out_rows) <> 'array' OR jsonb_array_length(out_rows) = 0 THEN
        RETURN;
    END IF;

    FOR v_root_col IN
        SELECT DISTINCT split_part(p, '.', 1)
          FROM unnest(in_dot_paths) p
         WHERE strpos(p, '.') > 0
         ORDER BY 1
    LOOP
        SELECT array_agg(p ORDER BY p),
               coalesce(jsonb_object_agg(p, 'null'::jsonb), '{}'::jsonb)
          INTO v_sub_paths, v_sub_nulls
          FROM unnest(in_dot_paths) p
         WHERE split_part(p, '.', 1) = v_root_col;

        SELECT coalesce(jsonb_agg(DISTINCT v), '[]'::jsonb) INTO v_keys
          FROM (
              SELECT nullif(a_skd_filter_scalar(r->v_root_col), '') AS v
                FROM jsonb_array_elements(out_rows) r
          ) s
         WHERE v IS NOT NULL AND pg_input_is_valid(v, 'uuid');

        IF jsonb_array_length(v_keys) = 0 THEN
            SELECT coalesce(jsonb_agg(r || v_sub_nulls ORDER BY ord), '[]'::jsonb)
              INTO out_rows
              FROM jsonb_array_elements(out_rows) WITH ORDINALITY t(r, ord);
            CONTINUE;
        END IF;

        v_base_sql := format(
            'SELECT DISTINCT k::text AS "_skd_lkey", k::uuid AS %I FROM jsonb_array_elements_text($1->''keys'') k',
            v_root_col
        );
        SELECT d.out_sql, d.out_error
          INTO v_lookup_sql, out_error
          FROM a_skd_build_deref_query(in_refs, v_base_sql, in_report, v_sub_paths) d;
        IF out_error IS NOT NULL THEN
            RETURN;
        END IF;

        v_exec := a_execute_rls_skd_query(v_lookup_sql, current_schema(), jsonb_build_object('keys', v_keys), 200000, 1);
        IF coalesce((v_exec->>'overflow')::boolean, false) THEN
            out_error := format('Dot-walk key cardinality exceeded limit for %s.', v_root_col);
            RETURN;
        END IF;

        SELECT coalesce(jsonb_object_agg(
            lr->>'_skd_lkey',
            (lr - '_skd_lkey' - v_root_col)
        ), '{}'::jsonb) INTO v_lookup_map
          FROM jsonb_array_elements(coalesce(v_exec->'rows', '[]'::jsonb)) lr
         WHERE nullif(lr->>'_skd_lkey', '') IS NOT NULL;

        SELECT coalesce(jsonb_agg(
            r || coalesce(v_lookup_map->(a_skd_filter_scalar(r->v_root_col)), v_sub_nulls)
            ORDER BY ord
        ), '[]'::jsonb) INTO out_rows
          FROM jsonb_array_elements(out_rows) WITH ORDINALITY t(r, ord);
    END LOOP;
END;
$$;
REVOKE ALL ON FUNCTION a_skd_enrich_rows_with_dot_paths(text[], jsonb, a_skd_report_map, text[]) FROM PUBLIC, r1_runtime;

-- SKV-05: Evaluate DataSetLink join key (supports direct field name AND compiled AST expression!).
CREATE OR REPLACE FUNCTION a_skd_eval_link_key(
    in_row jsonb,
    in_expr text,
    in_ast jsonb DEFAULT NULL
) RETURNS text
LANGUAGE plpgsql IMMUTABLE AS
$$
DECLARE
    v_expr text := btrim(coalesce(in_expr, ''));
    v_val jsonb;
    v_num numeric;
BEGIN
    IF v_expr = '' THEN RETURN NULL; END IF;
    IF in_row ? v_expr THEN
        v_val := in_row->v_expr;
    ELSIF jsonb_typeof(in_ast) = 'object' AND in_ast ? 'kind' THEN
        BEGIN
            v_val := a_skd_eval_row(in_ast, in_row);
        EXCEPTION WHEN others THEN
            RETURN NULL;
        END;
    ELSE
        RETURN NULL;
    END IF;
    IF v_val IS NULL OR jsonb_typeof(v_val) = 'null' OR (jsonb_typeof(v_val) = 'object' AND v_val->>'kind' = 'null') THEN
        RETURN NULL;
    END IF;
    IF jsonb_typeof(v_val) = 'number' OR (jsonb_typeof(v_val) = 'object' AND v_val->>'kind' IN ('decimal','integer')) THEN
        v_num := a_skd_json_to_numeric(v_val);
        IF v_num IS NOT NULL THEN
            RETURN 'num:' || CASE
                WHEN strpos(v_num::text, '.') > 0 THEN trim(trailing '.' from trim(trailing '0' from v_num::text))
                ELSE v_num::text
            END;
        END IF;
    END IF;
    RETURN 'str:' || a_skd_filter_scalar(v_val);
END;
$$;
REVOKE ALL ON FUNCTION a_skd_eval_link_key(jsonb, text, jsonb) FROM PUBLIC, r1_runtime;

-- SKV2-03: Shallow top-level JSON null stripper (preserves nested {"kind":"null","raw":null} intact!).
CREATE OR REPLACE FUNCTION a_skd_strip_top_nulls(in_obj jsonb)
RETURNS jsonb
LANGUAGE sql IMMUTABLE AS
$$
    SELECT coalesce(jsonb_object_agg(k, v), '{}'::jsonb)
      FROM jsonb_each(coalesce(in_obj, '{}'::jsonb)) t(k, v)
     WHERE jsonb_typeof(v) <> 'null';
$$;
REVOKE ALL ON FUNCTION a_skd_strip_top_nulls(jsonb) FROM PUBLIC, r1_runtime;

-- SKV2-03: Fail-closed scalar/arithmetic/Unicode expression evaluator for DataSetLink conditions.
-- Supports Unicode identifiers (e.g. Cyrillic), dot paths, string literals with '' / "" escapes,
-- numeric/boolean/null literals, parentheses, and binary/unary + - * /. Raises P2001 on unsupported syntax.
CREATE OR REPLACE FUNCTION a_skd_eval_link_expr(
    in_row jsonb,
    in_expr text
) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE AS
$$
DECLARE
    v_expr text := btrim(coalesce(in_expr, ''));
    v_len integer;
    v_i integer;
    v_depth integer;
    v_quote text;
    v_ch text;
    v_wraps boolean;
    v_prev_sig text;
    v_add_pos integer := 0;
    v_add_op text := NULL;
    v_mul_pos integer := 0;
    v_mul_op text := NULL;
    v_lhs jsonb;
    v_rhs jsonb;
    v_lnum numeric;
    v_rnum numeric;
    v_q text;
    v_closed_early boolean;
    v_cur jsonb;
    v_seg text;
BEGIN
    IF v_expr = '' THEN
        RAISE SQLSTATE 'P2001' USING MESSAGE = 'Unsupported DataSetLink condition expression: empty expression';
    END IF;

    -- Strip balanced outer parentheses (doubled-quote aware)
    LOOP
        v_len := length(v_expr);
        EXIT WHEN v_len < 2 OR left(v_expr, 1) <> '(' OR right(v_expr, 1) <> ')';
        v_depth := 0;
        v_quote := NULL;
        v_wraps := true;
        v_i := 1;
        WHILE v_i <= v_len LOOP
            v_ch := substr(v_expr, v_i, 1);
            IF v_quote IS NOT NULL THEN
                IF v_ch = v_quote THEN
                    IF v_i < v_len AND substr(v_expr, v_i + 1, 1) = v_quote THEN
                        v_i := v_i + 1;
                    ELSE
                        v_quote := NULL;
                    END IF;
                END IF;
            ELSIF v_ch IN ('''', '"') THEN
                v_quote := v_ch;
            ELSIF v_ch = '(' THEN
                v_depth := v_depth + 1;
            ELSIF v_ch = ')' THEN
                v_depth := v_depth - 1;
                IF v_depth = 0 AND v_i < v_len THEN
                    v_wraps := false;
                    EXIT;
                END IF;
            END IF;
            v_i := v_i + 1;
        END LOOP;
        EXIT WHEN NOT v_wraps OR v_depth <> 0 OR v_quote IS NOT NULL;
        v_expr := btrim(substr(v_expr, 2, v_len - 2));
    END LOOP;

    IF v_expr = '' THEN
        RAISE SQLSTATE 'P2001' USING MESSAGE = 'Unsupported DataSetLink condition expression: empty parentheses';
    END IF;

    -- Single left-to-right scan for rightmost top-level binary + / - and * / /
    v_len := length(v_expr);
    v_depth := 0;
    v_quote := NULL;
    v_prev_sig := NULL;
    v_i := 1;
    WHILE v_i <= v_len LOOP
        v_ch := substr(v_expr, v_i, 1);
        IF v_quote IS NOT NULL THEN
            IF v_ch = v_quote THEN
                IF v_i < v_len AND substr(v_expr, v_i + 1, 1) = v_quote THEN
                    v_i := v_i + 1;
                ELSE
                    v_quote := NULL;
                    v_prev_sig := v_ch;
                END IF;
            END IF;
        ELSIF v_ch IN ('''', '"') THEN
            v_quote := v_ch;
        ELSIF v_ch = '(' THEN
            v_depth := v_depth + 1;
            v_prev_sig := v_ch;
        ELSIF v_ch = ')' THEN
            v_depth := v_depth - 1;
            IF v_depth < 0 THEN
                RAISE SQLSTATE 'P2001' USING MESSAGE = format('Unsupported DataSetLink condition expression (unbalanced parentheses): %s', v_expr);
            END IF;
            v_prev_sig := v_ch;
        ELSIF v_depth = 0 AND v_ch IN ('+', '-')
              AND v_prev_sig IS NOT NULL AND v_prev_sig NOT IN ('(', '+', '-', '*', '/') THEN
            v_add_pos := v_i;
            v_add_op := v_ch;
            v_prev_sig := v_ch;
        ELSIF v_depth = 0 AND v_ch IN ('*', '/') THEN
            v_mul_pos := v_i;
            v_mul_op := v_ch;
            v_prev_sig := v_ch;
        ELSIF v_ch !~ '\s' THEN
            v_prev_sig := v_ch;
        END IF;
        v_i := v_i + 1;
    END LOOP;

    IF v_quote IS NOT NULL OR v_depth <> 0 THEN
        RAISE SQLSTATE 'P2001' USING MESSAGE = format('Unsupported DataSetLink condition expression (unterminated quote or paren): %s', v_expr);
    END IF;

    IF v_add_pos > 0 THEN
        v_lhs := a_skd_eval_link_expr(in_row, substr(v_expr, 1, v_add_pos - 1));
        v_rhs := a_skd_eval_link_expr(in_row, substr(v_expr, v_add_pos + 1));
        IF a_skd_filter_scalar(v_lhs) IS NULL OR a_skd_filter_scalar(v_rhs) IS NULL THEN
            RETURN 'null'::jsonb;
        END IF;
        v_lnum := a_skd_json_to_numeric(v_lhs);
        v_rnum := a_skd_json_to_numeric(v_rhs);
        IF v_add_op = '+' THEN
            IF v_lnum IS NOT NULL AND v_rnum IS NOT NULL THEN
                RETURN to_jsonb(v_lnum + v_rnum);
            END IF;
            RETURN to_jsonb(a_skd_filter_scalar(v_lhs) || a_skd_filter_scalar(v_rhs));
        ELSE
            IF v_lnum IS NOT NULL AND v_rnum IS NOT NULL THEN
                RETURN to_jsonb(v_lnum - v_rnum);
            END IF;
            RETURN 'null'::jsonb;
        END IF;
    END IF;

    IF v_mul_pos > 0 THEN
        v_lhs := a_skd_eval_link_expr(in_row, substr(v_expr, 1, v_mul_pos - 1));
        v_rhs := a_skd_eval_link_expr(in_row, substr(v_expr, v_mul_pos + 1));
        IF a_skd_filter_scalar(v_lhs) IS NULL OR a_skd_filter_scalar(v_rhs) IS NULL THEN
            RETURN 'null'::jsonb;
        END IF;
        v_lnum := a_skd_json_to_numeric(v_lhs);
        v_rnum := a_skd_json_to_numeric(v_rhs);
        IF v_lnum IS NULL OR v_rnum IS NULL THEN
            RETURN 'null'::jsonb;
        END IF;
        IF v_mul_op = '*' THEN
            RETURN to_jsonb(v_lnum * v_rnum);
        ELSIF v_rnum = 0 THEN
            RETURN 'null'::jsonb;
        ELSE
            RETURN to_jsonb(v_lnum / v_rnum);
        END IF;
    END IF;

    -- Numeric literal
    IF v_expr ~ '^[+-]?[0-9]+(\.[0-9]+)?$' THEN
        RETURN to_jsonb(v_expr::numeric);
    END IF;

    -- Unary + / -
    IF left(v_expr, 1) IN ('+', '-') THEN
        v_rhs := a_skd_eval_link_expr(in_row, btrim(substr(v_expr, 2)));
        v_rnum := a_skd_json_to_numeric(v_rhs);
        IF v_rnum IS NULL THEN
            RETURN 'null'::jsonb;
        END IF;
        RETURN to_jsonb(CASE WHEN left(v_expr, 1) = '-' THEN -v_rnum ELSE v_rnum END);
    END IF;

    -- Quoted string literal with doubled-quote unescaping ('' -> ', "" -> ")
    v_q := left(v_expr, 1);
    IF v_q IN ('''', '"') AND v_len >= 2 AND right(v_expr, 1) = v_q THEN
        v_closed_early := false;
        v_i := 2;
        WHILE v_i <= v_len LOOP
            IF substr(v_expr, v_i, 1) = v_q THEN
                IF v_i < v_len AND substr(v_expr, v_i + 1, 1) = v_q THEN
                    v_i := v_i + 2;
                    CONTINUE;
                ELSIF v_i < v_len THEN
                    v_closed_early := true;
                    EXIT;
                END IF;
            END IF;
            v_i := v_i + 1;
        END LOOP;
        IF NOT v_closed_early THEN
            RETURN to_jsonb(replace(substr(v_expr, 2, v_len - 2), v_q || v_q, v_q));
        END IF;
    END IF;

    -- Boolean / NULL literals
    IF lower(v_expr) IN ('true', 'false') THEN
        RETURN to_jsonb(lower(v_expr) = 'true');
    END IF;
    IF lower(v_expr) = 'null' THEN
        RETURN 'null'::jsonb;
    END IF;

    -- Unicode identifier or dot-path (incl. Cyrillic field names like Категория)
    IF v_expr ~ '^[A-Za-z_\u0080-\uD7FF\uE000-\uFFFD][A-Za-z0-9_$\u0080-\uD7FF\uE000-\uFFFD]*(\.[A-Za-z_\u0080-\uD7FF\uE000-\uFFFD][A-Za-z0-9_$\u0080-\uD7FF\uE000-\uFFFD]*)*$' THEN
        IF in_row ? v_expr THEN
            RETURN coalesce(in_row->v_expr, 'null'::jsonb);
        END IF;
        IF strpos(v_expr, '.') > 0 THEN
            v_cur := in_row;
            FOREACH v_seg IN ARRAY string_to_array(v_expr, '.') LOOP
                IF jsonb_typeof(v_cur) = 'object' AND v_cur ? v_seg THEN
                    v_cur := v_cur->v_seg;
                ELSE
                    RETURN 'null'::jsonb;
                END IF;
            END LOOP;
            RETURN coalesce(v_cur, 'null'::jsonb);
        END IF;
        RETURN 'null'::jsonb;
    END IF;

    RAISE SQLSTATE 'P2001' USING MESSAGE = format('Unsupported DataSetLink condition expression: %s', v_expr);
END;
$$;
REVOKE ALL ON FUNCTION a_skd_eval_link_expr(jsonb, text) FROM PUBLIC, r1_runtime;

-- SKV-05 + SKV2-03: Fail-closed DataSetLink condition evaluator (AND / OR / NOT / comparisons / IS [NOT] NULL).
-- Supports Unicode identifiers, arithmetic LHS/RHS expressions, and ''/"" escaped string literals.
-- Raises SQLSTATE P2001 on any unsupported or malformed linkCondition (NEVER fail-open!).
CREATE OR REPLACE FUNCTION a_skd_eval_link_condition(
    in_row jsonb,
    in_cond text
) RETURNS boolean
LANGUAGE plpgsql IMMUTABLE AS
$$
DECLARE
    v_cond text := btrim(coalesce(in_cond, ''));
    v_depth integer := 0;
    v_quote text := NULL;
    v_ch text;
    v_two text;
    v_i integer;
    v_len integer;
    v_wraps boolean;
    v_part text;
    v_parts text[];
    v_start integer;
    v_m text[];
    v_lhs_val jsonb;
    v_rhs_val jsonb;
    v_ltxt text;
    v_rtxt text;
    v_lnum numeric;
    v_rnum numeric;
    v_op text := NULL;
    v_op_pos integer := 0;
    v_lhs_raw text;
    v_rhs_raw text;
BEGIN
    IF v_cond = '' THEN RETURN true; END IF;

    -- Strip balanced outer parentheses (doubled-quote aware)
    LOOP
        v_len := length(v_cond);
        EXIT WHEN v_len < 2 OR left(v_cond, 1) <> '(' OR right(v_cond, 1) <> ')';
        v_depth := 0;
        v_quote := NULL;
        v_wraps := true;
        v_i := 1;
        WHILE v_i <= v_len LOOP
            v_ch := substr(v_cond, v_i, 1);
            IF v_quote IS NOT NULL THEN
                IF v_ch = v_quote THEN
                    IF v_i < v_len AND substr(v_cond, v_i + 1, 1) = v_quote THEN
                        v_i := v_i + 1;
                    ELSE
                        v_quote := NULL;
                    END IF;
                END IF;
            ELSIF v_ch IN ('''', '"') THEN
                v_quote := v_ch;
            ELSIF v_ch = '(' THEN
                v_depth := v_depth + 1;
            ELSIF v_ch = ')' THEN
                v_depth := v_depth - 1;
                IF v_depth = 0 AND v_i < v_len THEN v_wraps := false; EXIT; END IF;
            END IF;
            v_i := v_i + 1;
        END LOOP;
        EXIT WHEN NOT v_wraps OR v_depth <> 0 OR v_quote IS NOT NULL;
        v_cond := btrim(substr(v_cond, 2, v_len - 2));
    END LOOP;

    -- Split top-level OR (doubled-quote aware)
    v_parts := ARRAY[]::text[];
    v_depth := 0; v_quote := NULL; v_start := 1; v_len := length(v_cond);
    v_i := 1;
    WHILE v_i <= v_len LOOP
        v_ch := substr(v_cond, v_i, 1);
        IF v_quote IS NOT NULL THEN
            IF v_ch = v_quote THEN
                IF v_i < v_len AND substr(v_cond, v_i + 1, 1) = v_quote THEN
                    v_i := v_i + 1;
                ELSE
                    v_quote := NULL;
                END IF;
            END IF;
        ELSIF v_ch IN ('''', '"') THEN
            v_quote := v_ch;
        ELSIF v_ch = '(' THEN
            v_depth := v_depth + 1;
        ELSIF v_ch = ')' THEN
            v_depth := greatest(0, v_depth - 1);
        ELSIF v_depth = 0 AND upper(substr(v_cond, v_i, 2)) = 'OR'
              AND (v_i = 1 OR substr(v_cond, v_i - 1, 1) ~ '[\s)]')
              AND (v_i + 2 > v_len OR substr(v_cond, v_i + 2, 1) ~ '[\s(]') THEN
            v_parts := array_append(v_parts, substr(v_cond, v_start, v_i - v_start));
            v_start := v_i + 2;
            v_i := v_i + 1;
        END IF;
        v_i := v_i + 1;
    END LOOP;
    IF cardinality(v_parts) > 0 THEN
        v_parts := array_append(v_parts, substr(v_cond, v_start));
        FOREACH v_part IN ARRAY v_parts LOOP
            IF a_skd_eval_link_condition(in_row, v_part) THEN RETURN true; END IF;
        END LOOP;
        RETURN false;
    END IF;

    -- Split top-level AND (doubled-quote aware)
    v_parts := ARRAY[]::text[];
    v_depth := 0; v_quote := NULL; v_start := 1;
    v_i := 1;
    WHILE v_i <= v_len LOOP
        v_ch := substr(v_cond, v_i, 1);
        IF v_quote IS NOT NULL THEN
            IF v_ch = v_quote THEN
                IF v_i < v_len AND substr(v_cond, v_i + 1, 1) = v_quote THEN
                    v_i := v_i + 1;
                ELSE
                    v_quote := NULL;
                END IF;
            END IF;
        ELSIF v_ch IN ('''', '"') THEN
            v_quote := v_ch;
        ELSIF v_ch = '(' THEN
            v_depth := v_depth + 1;
        ELSIF v_ch = ')' THEN
            v_depth := greatest(0, v_depth - 1);
        ELSIF v_depth = 0 AND upper(substr(v_cond, v_i, 3)) = 'AND'
              AND (v_i = 1 OR substr(v_cond, v_i - 1, 1) ~ '[\s)]')
              AND (v_i + 3 > v_len OR substr(v_cond, v_i + 3, 1) ~ '[\s(]') THEN
            v_parts := array_append(v_parts, substr(v_cond, v_start, v_i - v_start));
            v_start := v_i + 3;
            v_i := v_i + 2;
        END IF;
        v_i := v_i + 1;
    END LOOP;
    IF cardinality(v_parts) > 0 THEN
        v_parts := array_append(v_parts, substr(v_cond, v_start));
        FOREACH v_part IN ARRAY v_parts LOOP
            IF NOT a_skd_eval_link_condition(in_row, v_part) THEN RETURN false; END IF;
        END LOOP;
        RETURN true;
    END IF;

    -- Leading NOT (do not match identifiers starting with 'not', e.g. 'note')
    IF v_cond ~* '^NOT(\s+|\()' THEN
        RETURN NOT a_skd_eval_link_condition(in_row, regexp_replace(v_cond, '^NOT\s*', '', 'i'));
    END IF;

    -- IS [NOT] NULL (supports Unicode identifiers and compound LHS expressions)
    v_m := regexp_match(v_cond, '^(.+?)\s+IS\s+(NOT\s+)?NULL$', 'i');
    IF v_m IS NOT NULL THEN
        v_lhs_val := a_skd_eval_link_expr(in_row, btrim(v_m[1]));
        v_ltxt := a_skd_filter_scalar(v_lhs_val);
        RETURN CASE WHEN v_m[2] IS NOT NULL THEN v_ltxt IS NOT NULL ELSE v_ltxt IS NULL END;
    END IF;

    -- Split at top-level comparison operator outside quotes and parentheses
    v_depth := 0; v_quote := NULL; v_i := 1;
    WHILE v_i <= v_len LOOP
        v_ch := substr(v_cond, v_i, 1);
        IF v_quote IS NOT NULL THEN
            IF v_ch = v_quote THEN
                IF v_i < v_len AND substr(v_cond, v_i + 1, 1) = v_quote THEN
                    v_i := v_i + 1;
                ELSE
                    v_quote := NULL;
                END IF;
            END IF;
        ELSIF v_ch IN ('''', '"') THEN
            v_quote := v_ch;
        ELSIF v_ch = '(' THEN
            v_depth := v_depth + 1;
        ELSIF v_ch = ')' THEN
            v_depth := v_depth - 1;
            IF v_depth < 0 THEN
                RAISE SQLSTATE 'P2001' USING MESSAGE = format('Unsupported DataSetLink condition expression: %s', v_cond);
            END IF;
        ELSIF v_depth = 0 THEN
            v_two := substr(v_cond, v_i, 2);
            IF v_two IN ('<>', '!=', '<=', '>=') THEN
                v_op_pos := v_i;
                v_op := v_two;
                EXIT;
            ELSIF v_ch IN ('=', '<', '>') THEN
                v_op_pos := v_i;
                v_op := v_ch;
                EXIT;
            END IF;
        END IF;
        v_i := v_i + 1;
    END LOOP;

    IF v_op_pos = 0 OR v_op IS NULL THEN
        RAISE SQLSTATE 'P2001' USING MESSAGE = format('Unsupported DataSetLink condition expression: %s', v_cond);
    END IF;

    v_lhs_raw := btrim(substr(v_cond, 1, v_op_pos - 1));
    v_rhs_raw := btrim(substr(v_cond, v_op_pos + length(v_op)));
    IF v_lhs_raw = '' OR v_rhs_raw = '' THEN
        RAISE SQLSTATE 'P2001' USING MESSAGE = format('Unsupported DataSetLink condition expression: %s', v_cond);
    END IF;

    v_lhs_val := a_skd_eval_link_expr(in_row, v_lhs_raw);
    v_rhs_val := a_skd_eval_link_expr(in_row, v_rhs_raw);

    v_ltxt := a_skd_filter_scalar(v_lhs_val);
    v_rtxt := a_skd_filter_scalar(v_rhs_val);
    IF v_ltxt IS NULL OR v_rtxt IS NULL THEN RETURN false; END IF;

    IF (jsonb_typeof(v_lhs_val) = 'number' OR (jsonb_typeof(v_lhs_val) = 'object' AND v_lhs_val->>'kind' IN ('decimal','integer')))
       AND (jsonb_typeof(v_rhs_val) = 'number' OR (jsonb_typeof(v_rhs_val) = 'object' AND v_rhs_val->>'kind' IN ('decimal','integer'))) THEN
        v_lnum := a_skd_json_to_numeric(v_lhs_val);
        v_rnum := a_skd_json_to_numeric(v_rhs_val);
        IF v_lnum IS NOT NULL AND v_rnum IS NOT NULL THEN
            RETURN CASE v_op
                WHEN '=' THEN v_lnum = v_rnum
                WHEN '<>' THEN v_lnum <> v_rnum
                WHEN '!=' THEN v_lnum <> v_rnum
                WHEN '<' THEN v_lnum < v_rnum
                WHEN '<=' THEN v_lnum <= v_rnum
                WHEN '>' THEN v_lnum > v_rnum
                WHEN '>=' THEN v_lnum >= v_rnum
                ELSE false
            END;
        END IF;
    END IF;

    RETURN CASE v_op
        WHEN '=' THEN v_ltxt = v_rtxt
        WHEN '<>' THEN v_ltxt <> v_rtxt
        WHEN '!=' THEN v_ltxt <> v_rtxt
        WHEN '<' THEN v_ltxt < v_rtxt
        WHEN '<=' THEN v_ltxt <= v_rtxt
        WHEN '>' THEN v_ltxt > v_rtxt
        WHEN '>=' THEN v_ltxt >= v_rtxt
        ELSE false
    END;
END;
$$;
REVOKE ALL ON FUNCTION a_skd_eval_link_condition(jsonb, text) FROM PUBLIC, r1_runtime;

-- SKB-13 + SKV-05: Set-based O(N) Multi-Dataset Node Evaluator (DataSetUnion / DataSetObject / Query under RLS).
CREATE OR REPLACE FUNCTION a_skd_eval_dataset_node(
    in_node jsonb,
    in_params jsonb,
    in_scan_limit integer,
    in_object_datasets jsonb,
    OUT out_rows jsonb,
    OUT out_overflow boolean,
    OUT out_error text
)
LANGUAGE plpgsql AS
$$
DECLARE
    v_kind text := lower(coalesce(in_node->>'kind', 'query'));
    v_sql text;
    v_arity integer;
    v_exec jsonb;
    v_obj_name text;
    v_child jsonb;
    v_child_rows jsonb;
    v_child_ov boolean;
    v_child_err text;
    v_branch_arr jsonb[] := ARRAY[]::jsonb[];
    v_null_pad jsonb := '{}'::jsonb;
    v_total integer := 0;
BEGIN
    out_rows := '[]'::jsonb;
    out_overflow := false;
    out_error := NULL;

    IF v_kind = 'query' THEN
        v_sql := nullif(btrim(coalesce(in_node->>'compiledSql', in_node->>'queryText', '')), '');
        IF v_sql IS NULL THEN
            out_error := format('Query dataset %s has empty SQL.', coalesce(in_node->>'name', 'unnamed'));
            RETURN;
        END IF;
        v_arity := CASE
            WHEN pg_input_is_valid(in_node->>'paramArity', 'integer') THEN (in_node->>'paramArity')::integer
            WHEN in_node->>'queryLanguage' = 'onec' THEN 2
            ELSE 1
        END;
        v_exec := a_execute_rls_skd_query(v_sql, current_schema(), coalesce(in_params, '{}'::jsonb), in_scan_limit, v_arity);
        IF coalesce((v_exec->>'overflow')::boolean, false) THEN
            out_overflow := true;
            RETURN;
        END IF;
        out_rows := coalesce(v_exec->'rows', '[]'::jsonb);
        RETURN;
    ELSIF v_kind = 'object' THEN
        v_obj_name := coalesce(nullif(btrim(in_node->>'objectName'), ''), nullif(btrim(in_node->>'name'), ''));
        IF v_obj_name IS NOT NULL AND jsonb_typeof(in_object_datasets) = 'object' THEN
            IF jsonb_typeof(in_object_datasets->v_obj_name) = 'array' THEN
                out_rows := in_object_datasets->v_obj_name;
            ELSIF jsonb_typeof(in_object_datasets->(in_node->>'name')) = 'array' THEN
                out_rows := in_object_datasets->(in_node->>'name');
            END IF;
        END IF;
        IF jsonb_array_length(out_rows) > in_scan_limit THEN
            out_overflow := true;
            out_rows := '[]'::jsonb;
        END IF;
        RETURN;
    ELSIF v_kind = 'union' THEN
        FOR v_child IN SELECT value FROM jsonb_array_elements(coalesce(in_node->'items', '[]'::jsonb)) LOOP
            SELECT r.out_rows, r.out_overflow, r.out_error
              INTO v_child_rows, v_child_ov, v_child_err
              FROM a_skd_eval_dataset_node(v_child, in_params, in_scan_limit, in_object_datasets) r;
            IF v_child_err IS NOT NULL THEN out_error := v_child_err; RETURN; END IF;
            IF v_child_ov THEN out_overflow := true; RETURN; END IF;
            v_total := v_total + jsonb_array_length(v_child_rows);
            IF v_total > in_scan_limit THEN
                out_overflow := true;
                RETURN;
            END IF;
            v_branch_arr := array_append(v_branch_arr, v_child_rows);
        END LOOP;

        IF cardinality(v_branch_arr) = 0 THEN
            RETURN;
        END IF;

        -- Compute unified column null-padding map ONCE, then pad & concatenate all rows in ONE O(N) SQL pass!
        SELECT coalesce(jsonb_object_agg(col, 'null'::jsonb), '{}'::jsonb)
          INTO v_null_pad
          FROM (
              SELECT x AS col
                FROM jsonb_array_elements_text(CASE WHEN jsonb_typeof(in_node->'fields') = 'array' THEN in_node->'fields' ELSE '[]'::jsonb END) x
              UNION
              SELECT DISTINCT k AS col
                FROM unnest(v_branch_arr) b(rows_json)
               CROSS JOIN LATERAL jsonb_array_elements(b.rows_json) rr
               CROSS JOIN LATERAL jsonb_object_keys(rr) k
          ) cols;

        SELECT coalesce(jsonb_agg(v_null_pad || r ORDER BY b_ord, r_ord), '[]'::jsonb)
          INTO out_rows
          FROM unnest(v_branch_arr) WITH ORDINALITY b(rows_json, b_ord)
         CROSS JOIN LATERAL jsonb_array_elements(b.rows_json) WITH ORDINALITY t(r, r_ord);
        RETURN;
    END IF;

    out_error := format('Unsupported dataset kind: %s', v_kind);
END;
$$;
REVOKE ALL ON FUNCTION a_skd_eval_dataset_node(jsonb, jsonb, integer, jsonb) FROM PUBLIC, r1_runtime;

-- SKB-13 + SKV-05: Set-based O(N + M) hash-join Multi-Dataset Plan Executor
-- Honors link.sourceDataSet (arbitrary order & chained links A->B->C), AST keys, and fail-closed linkCondition!
CREATE OR REPLACE FUNCTION a_skd_execute_dataset_plan(
    in_variant jsonb,
    in_report a_skd_report_map,
    in_params jsonb,
    in_scan_limit integer,
    in_object_datasets jsonb DEFAULT '{}'::jsonb,
    OUT out_rows jsonb,
    OUT out_overflow boolean,
    OUT out_error text
)
LANGUAGE plpgsql AS
$$
DECLARE
    v_datasets jsonb := coalesce(in_variant->'dataSets', '[]'::jsonb);
    v_links jsonb := coalesce(in_variant->'dataSetLinks', '[]'::jsonb);
    v_by_name jsonb := '{}'::jsonb;
    v_owner_alias jsonb := '{}'::jsonb;
    v_dest_set text[] := ARRAY[]::text[];
    v_ds jsonb;
    v_ds_rows jsonb;
    v_ds_ov boolean;
    v_ds_err text;
    v_link jsonb;
    v_src_name text;
    v_dst_name text;
    v_src_owner text;
    v_src_rows jsonb;
    v_dest_rows jsonb;
    v_dest_nulls jsonb;
    v_src_expr text;
    v_dst_expr text;
    v_src_ast jsonb;
    v_dst_ast jsonb;
    v_required boolean;
    v_cond text;
    v_next_cnt integer;
    v_next_rows jsonb;
    v_root_name text;
    v_hops integer;
BEGIN
    out_rows := '[]'::jsonb;
    out_overflow := false;
    out_error := NULL;

    IF jsonb_typeof(v_datasets) <> 'array' OR jsonb_array_length(v_datasets) = 0 THEN
        RETURN;
    END IF;

    FOR v_ds IN SELECT value FROM jsonb_array_elements(v_datasets) LOOP
        SELECT r.out_rows, r.out_overflow, r.out_error
          INTO v_ds_rows, v_ds_ov, v_ds_err
          FROM a_skd_eval_dataset_node(v_ds, in_params, in_scan_limit, in_object_datasets) r;
        IF v_ds_err IS NOT NULL THEN out_error := v_ds_err; RETURN; END IF;
        IF v_ds_ov THEN out_overflow := true; RETURN; END IF;
        v_by_name := v_by_name || jsonb_build_object(coalesce(v_ds->>'name', ''), v_ds_rows);
    END LOOP;

    IF jsonb_typeof(v_links) <> 'array' OR jsonb_array_length(v_links) = 0 THEN
        out_rows := coalesce(v_by_name->(v_datasets->0->>'name'), '[]'::jsonb);
        RETURN;
    END IF;

    FOR v_link IN SELECT value FROM jsonb_array_elements(v_links) LOOP
        v_src_name := nullif(btrim(coalesce(v_link->>'sourceDataSet', '')), '');
        v_dst_name := nullif(btrim(coalesce(v_link->>'destinationDataSet', '')), '');
        IF v_src_name IS NULL OR NOT (v_by_name ? v_src_name) THEN
            out_error := format('DataSetLink references unknown sourceDataSet: %s', coalesce(v_src_name, '<NULL>'));
            RETURN;
        END IF;
        IF v_dst_name IS NULL OR NOT (v_by_name ? v_dst_name) THEN
            out_error := format('DataSetLink references unknown destinationDataSet: %s', coalesce(v_dst_name, '<NULL>'));
            RETURN;
        END IF;
        v_dest_set := array_append(v_dest_set, v_dst_name);

        -- Resolve transitive owner if v_src_name was already absorbed by a prior link
        v_src_owner := v_src_name;
        v_hops := 0;
        WHILE (v_owner_alias ? v_src_owner) AND v_hops < 32 LOOP
            v_src_owner := v_owner_alias->>v_src_owner;
            v_hops := v_hops + 1;
        END LOOP;

        v_src_rows := coalesce(v_by_name->v_src_owner, '[]'::jsonb);
        v_dest_rows := coalesce(v_by_name->v_dst_name, '[]'::jsonb);
        v_src_expr := btrim(coalesce(v_link->>'sourceExpression', ''));
        v_dst_expr := btrim(coalesce(v_link->>'destinationExpression', ''));
        v_src_ast := v_link->'sourceAst';
        v_dst_ast := v_link->'destinationAst';
        v_required := coalesce((v_link->>'required')::boolean, false);
        v_cond := nullif(btrim(coalesce(v_link->>'linkCondition', '')), '');

        -- Fail-closed syntax check on linkCondition even if src/dest are empty!
        IF v_cond IS NOT NULL THEN
            BEGIN
                PERFORM a_skd_eval_link_condition('{}'::jsonb, v_cond);
            EXCEPTION WHEN SQLSTATE 'P2001' THEN
                out_error := SQLERRM;
                RETURN;
            END;
        END IF;

        SELECT coalesce(jsonb_object_agg(k, 'null'::jsonb), '{}'::jsonb)
          INTO v_dest_nulls
          FROM (
              SELECT DISTINCT k
                FROM jsonb_array_elements(v_dest_rows) dr
               CROSS JOIN LATERAL jsonb_object_keys(dr) k
          ) dk;

        BEGIN
            WITH src_rows AS (
                SELECT ord AS s_ord,
                       r AS sr,
                       a_skd_eval_link_key(r, v_src_expr, v_src_ast) AS skey
                  FROM jsonb_array_elements(v_src_rows) WITH ORDINALITY s(r, ord)
            ),
            dst_rows AS (
                SELECT ord AS d_ord,
                       r AS dr,
                       a_skd_eval_link_key(r, v_dst_expr, v_dst_ast) AS dkey
                  FROM jsonb_array_elements(v_dest_rows) WITH ORDINALITY d(r, ord)
            ),
            matched AS (
                SELECT s.s_ord,
                       d.d_ord,
                       (v_dest_nulls || s.sr || d.dr || a_skd_strip_top_nulls(s.sr)) AS merged
                  FROM src_rows s
                  JOIN dst_rows d ON s.skey IS NOT NULL AND d.dkey = s.skey
                 WHERE v_cond IS NULL
                    OR a_skd_eval_link_condition(v_dest_nulls || s.sr || d.dr || a_skd_strip_top_nulls(s.sr), v_cond)
            ),
            combined AS (
                SELECT s_ord, d_ord, merged AS r FROM matched
                UNION ALL
                SELECT s.s_ord, 0::bigint AS d_ord, (v_dest_nulls || s.sr) AS r
                  FROM src_rows s
                 WHERE NOT v_required
                   AND NOT EXISTS (SELECT 1 FROM matched m WHERE m.s_ord = s.s_ord)
            ),
            limited AS (
                SELECT s_ord, d_ord, r
                  FROM combined
                 ORDER BY s_ord, d_ord
                 LIMIT in_scan_limit + 1
            )
            SELECT count(*)::integer, coalesce(jsonb_agg(r ORDER BY s_ord, d_ord), '[]'::jsonb)
              INTO v_next_cnt, v_next_rows
              FROM limited;
        EXCEPTION WHEN SQLSTATE 'P2001' THEN
            out_error := SQLERRM;
            RETURN;
        END;

        IF v_next_cnt > in_scan_limit THEN
            out_overflow := true;
            RETURN;
        END IF;

        v_by_name := v_by_name || jsonb_build_object(v_src_owner, v_next_rows);
        IF v_dst_name <> v_src_owner THEN
            v_owner_alias := v_owner_alias || jsonb_build_object(v_dst_name, v_src_owner);
        END IF;
    END LOOP;

    -- Select primary root dataset (first declared dataset that is never a destinationDataSet, else dataSets[0])
    SELECT d->>'name' INTO v_root_name
      FROM jsonb_array_elements(v_datasets) d
     WHERE NOT ((d->>'name') = ANY(v_dest_set))
     LIMIT 1;
    v_root_name := coalesce(v_root_name, v_datasets->0->>'name');
    v_hops := 0;
    WHILE (v_owner_alias ? v_root_name) AND v_hops < 32 LOOP
        v_root_name := v_owner_alias->>v_root_name;
        v_hops := v_hops + 1;
    END LOOP;
    out_rows := coalesce(v_by_name->v_root_name, '[]'::jsonb);
END;
$$;
REVOKE ALL ON FUNCTION a_skd_execute_dataset_plan(jsonb, a_skd_report_map, jsonb, integer, jsonb) FROM PUBLIC, r1_runtime;

-- Recursive N-level group emitter (0, 1, 2, 3+ levels, plus Hierarchy/HierarchyOnly & server-side CA!)
DROP FUNCTION IF EXISTS a_skd_emit_group_level(jsonb, text[], integer, jsonb, jsonb, jsonb, jsonb, text, text, boolean, text[], text[], jsonb, a_skd_report_map, text, a_site_ref, a_auth_user_uuid, bigint, timestamptz, integer, jsonb) CASCADE;
DROP FUNCTION IF EXISTS a_skd_emit_group_level(jsonb, text[], integer, jsonb, jsonb, jsonb, jsonb, text, text, boolean, text[], text[], jsonb, a_skd_report_map, text, a_site_ref, a_auth_user_uuid, bigint, timestamptz, integer, jsonb, jsonb) CASCADE;
DROP FUNCTION IF EXISTS a_skd_emit_group_level(text[], jsonb, text[], integer, jsonb, jsonb, jsonb, jsonb, text, text, boolean, text[], text[], jsonb, a_skd_report_map, text, a_site_ref, a_auth_user_uuid, bigint, timestamptz, integer, jsonb, jsonb);

-- SKB-13: Recursive hierarchy level emitter for non-balance reports (Hierarchy / HierarchyOnly).
DROP FUNCTION IF EXISTS a_skd_emit_hierarchy_level(jsonb, text, text, jsonb, text, text[], integer, integer, jsonb, jsonb, jsonb, jsonb, text, text, boolean, text[], text[], jsonb, a_skd_report_map, text, a_site_ref, a_auth_user_uuid, bigint, timestamptz, jsonb, integer, integer, jsonb);
CREATE OR REPLACE FUNCTION a_skd_emit_hierarchy_level(
    in_refs text[],
    in_rows jsonb,
    in_field text,
    in_group_type text,
    in_parents_map jsonb,
    in_parent_id text,
    in_group_fields text[],
    in_level_idx integer,
    in_stream_level integer,
    in_parent_ctx jsonb,
    in_resources jsonb,
    in_group_filters jsonb,
    in_order jsonb,
    in_totals_placement text,
    in_detail_mode text,
    in_include_details boolean,
    in_record_keys text[],
    in_hidden text[],
    in_kind_map jsonb,
    in_report a_skd_report_map,
    in_result_id text,
    in_site a_site_ref,
    in_user_ref a_auth_user_uuid,
    in_pg_version bigint,
    in_expires timestamptz,
    in_variant jsonb,
    in_depth integer,
    INOUT io_seq integer,
    INOUT io_stream jsonb,
    OUT out_kept_rows jsonb
)
LANGUAGE plpgsql AS
$$
DECLARE
    v_targets jsonb := '[]'::jsonb;
    v_child_ids text[];
    v_cid text;
    v_sub_rows jsonb;
    v_direct_rows jsonb;
    v_has_sub boolean;
    v_is_folder boolean;
    v_meta jsonb;
    v_ctx jsonb;
    v_typed_ctx jsonb;
    v_key_typed jsonb;
    v_cell_vals jsonb;
    v_res jsonb;
    v_res_name text;
    v_res_ast jsonb;
    v_actions jsonb;
    v_tok text;
    v_child_kept jsonb;
    v_app_rules jsonb := coalesce(in_variant->'appearance', '[]'::jsonb);
    v_has_app boolean := (jsonb_typeof(v_app_rules) = 'array' AND jsonb_array_length(v_app_rules) > 0);
    v_item_app jsonb;
    v_sort_dir text := 'asc';
BEGIN
    out_kept_rows := '[]'::jsonb;
    IF in_depth > 16 THEN RETURN; END IF;

    SELECT lower(coalesce(o->>'dir', 'asc')) INTO v_sort_dir
      FROM jsonb_array_elements(coalesce(in_order, '[]'::jsonb)) o
     WHERE o->>'field' = in_field
     LIMIT 1;
    v_sort_dir := coalesce(v_sort_dir, 'asc');

    WITH RECURSIVE obs AS (
        SELECT DISTINCT coalesce(a_skd_filter_scalar(r->in_field), '') AS node_id
          FROM jsonb_array_elements(in_rows) r
    ),
    anc(node_id, parent_id, depth) AS (
        SELECT o.node_id, nullif(in_parents_map->o.node_id->>'parent', ''), 0 FROM obs o
        UNION
        SELECT a.parent_id, nullif(in_parents_map->a.parent_id->>'parent', ''), a.depth + 1
          FROM anc a WHERE a.parent_id IS NOT NULL AND a.depth < 16
    )
    SELECT coalesce(array_agg(DISTINCT node_id), ARRAY[]::text[]) INTO v_child_ids
      FROM anc WHERE parent_id IS NOT DISTINCT FROM in_parent_id;
    v_child_ids := a_skd_sort_group_keys(v_child_ids, in_kind_map->>in_field, v_sort_dir);

    FOREACH v_cid IN ARRAY v_child_ids LOOP
        WITH RECURSIVE row_anc(ord, r, cur_id, depth) AS (
            SELECT ord, r, coalesce(a_skd_filter_scalar(r->in_field), ''), 0
              FROM jsonb_array_elements(in_rows) WITH ORDINALITY t(r, ord)
            UNION ALL
            SELECT ra.ord, ra.r, nullif(in_parents_map->ra.cur_id->>'parent', ''), ra.depth + 1
              FROM row_anc ra WHERE ra.cur_id IS NOT NULL AND ra.depth < 16 AND ra.cur_id <> v_cid
        )
        SELECT coalesce(jsonb_agg(r ORDER BY ord), '[]'::jsonb) INTO v_sub_rows
          FROM row_anc WHERE cur_id = v_cid;
        IF jsonb_array_length(v_sub_rows) = 0 THEN CONTINUE; END IF;

        WITH RECURSIVE obs AS (
            SELECT DISTINCT coalesce(a_skd_filter_scalar(r->in_field), '') AS node_id
              FROM jsonb_array_elements(v_sub_rows) r
        ),
        anc(node_id, parent_id, depth) AS (
            SELECT o.node_id, nullif(in_parents_map->o.node_id->>'parent', ''), 0 FROM obs o
            UNION
            SELECT a.parent_id, nullif(in_parents_map->a.parent_id->>'parent', ''), a.depth + 1
              FROM anc a WHERE a.parent_id IS NOT NULL AND a.depth < 16
        )
        SELECT EXISTS (SELECT 1 FROM anc WHERE parent_id = v_cid) INTO v_has_sub;

        v_meta := coalesce(in_parents_map->v_cid, '{}'::jsonb);
        v_is_folder := v_has_sub OR coalesce((v_meta->>'isFolder')::boolean, false);
        IF in_group_type = 'hierarchy_only' AND NOT v_is_folder THEN CONTINUE; END IF;

        v_ctx := in_parent_ctx || jsonb_build_object(in_field, v_cid);
        v_typed_ctx := a_skd_typed_key_obj(v_ctx, in_kind_map);
        v_key_typed := a_skd_json_to_typed_kind(to_jsonb(v_cid), in_kind_map->>in_field)
            || CASE WHEN nullif(v_meta->>'title', '') IS NOT NULL THEN jsonb_build_object('presentation', v_meta->>'title') ELSE '{}'::jsonb END;
        v_cell_vals := jsonb_build_object(in_field, v_key_typed);
        FOR v_res IN SELECT value FROM jsonb_array_elements(in_resources) LOOP
            v_res_name := v_res->>'name';
            v_res_ast := a_skd_resource_ast(v_res, in_group_fields[1:in_level_idx]);
            v_cell_vals := v_cell_vals || jsonb_build_object(v_res_name, a_skd_eval_agg(v_res_ast, v_sub_rows));
        END LOOP;

        IF EXISTS (SELECT FROM jsonb_array_elements(in_group_filters) gf
                    WHERE gf->>'groupField'=in_field
                      AND NOT a_skd_row_matches_filters(v_cell_vals,jsonb_build_array(gf))) THEN
            CONTINUE;
        END IF;
        IF in_parent_id IS NULL THEN
            out_kept_rows := out_kept_rows || v_sub_rows;
        END IF;

        v_item_app := CASE WHEN v_has_app THEN a_skd_eval_server_appearance(a_skd_enrich_group_appearance_row(v_cell_vals, v_sub_rows), v_app_rules) ELSE '{}'::jsonb END;
        v_actions := '{}'::jsonb;
        v_tok := a_skd_mint_action_token(
            in_result_id, in_site, in_user_ref, in_report.report_code, in_pg_version,
            'drill_down', v_ctx, v_typed_ctx, NULL, NULL, NULL, v_targets, in_expires, '[]'::jsonb, NULL
        );
        v_actions := jsonb_build_object('_row', jsonb_build_object('token', v_tok, 'kind', 'drill_down', 'allowedTargets', v_targets));

        io_seq := io_seq + 1;
        io_stream := io_stream || jsonb_build_array(jsonb_build_object(
            'seq', io_seq, 'kind', 'group_open', 'level', in_stream_level, 'nodeName', in_field,
            'groupFields', jsonb_build_array(in_field), 'rowKey', v_typed_ctx, 'values', '{}'::jsonb
        ));
        io_seq := io_seq + 1;
        io_stream := io_stream || jsonb_build_array(jsonb_build_object(
            'seq', io_seq, 'kind', 'group_header', 'level', in_stream_level, 'nodeName', in_field,
            'groupFields', jsonb_build_array(in_field), 'rowKey', v_typed_ctx,
            'values', CASE WHEN in_totals_placement='begin' THEN v_cell_vals ELSE jsonb_build_object(in_field, v_key_typed) END,
            'actions', CASE WHEN in_totals_placement='begin' THEN v_actions ELSE '{}' END
        ) || CASE WHEN v_has_app THEN jsonb_build_object('appearance', v_item_app, 'serverAppearance', true) ELSE '{}'::jsonb END);

        IF v_has_sub THEN
            SELECT r.io_seq, r.io_stream, r.out_kept_rows
              INTO io_seq, io_stream, v_child_kept
              FROM a_skd_emit_hierarchy_level(
                  in_refs, v_sub_rows, in_field, in_group_type, in_parents_map, v_cid,
                  in_group_fields, in_level_idx, in_stream_level + 1, v_ctx,
                  in_resources, in_group_filters, in_order, in_totals_placement,
                  in_detail_mode, in_include_details, in_record_keys, in_hidden, in_kind_map,
                  in_report, in_result_id, in_site, in_user_ref, in_pg_version, in_expires,
                  in_variant, in_depth + 1, io_seq, io_stream
              ) r;
        END IF;
        IF in_group_type = 'hierarchy' THEN
            SELECT coalesce(jsonb_agg(r), '[]'::jsonb) INTO v_direct_rows
              FROM jsonb_array_elements(v_sub_rows) r
             WHERE coalesce(a_skd_filter_scalar(r->in_field),'') = v_cid;
            IF jsonb_array_length(v_direct_rows) > 0 THEN
                SELECT r.io_seq, r.io_stream, r.out_kept_rows
                  INTO io_seq, io_stream, v_child_kept
                  FROM a_skd_emit_group_level(
                      in_refs, v_direct_rows, in_group_fields, in_level_idx + 1, in_stream_level + 1, v_ctx,
                      in_resources, in_group_filters, in_order, in_totals_placement,
                      in_detail_mode, in_include_details, in_record_keys, in_hidden, in_kind_map,
                      in_report, in_result_id, in_site, in_user_ref, in_pg_version, in_expires,
                      io_seq, io_stream, in_variant
                  ) r;
            END IF;
        END IF;

        IF in_totals_placement = 'end' THEN
            io_seq := io_seq + 1;
            io_stream := io_stream || jsonb_build_array(jsonb_build_object(
                'seq', io_seq, 'kind', 'group_footer', 'level', in_stream_level, 'nodeName', in_field,
                'groupFields', jsonb_build_array(in_field), 'rowKey', v_typed_ctx,
                'values', v_cell_vals, 'actions', v_actions
            ) || CASE WHEN v_has_app THEN jsonb_build_object('appearance', v_item_app, 'serverAppearance', true) ELSE '{}'::jsonb END);
        END IF;
        io_seq := io_seq + 1;
        io_stream := io_stream || jsonb_build_array(jsonb_build_object(
            'seq', io_seq, 'kind', 'group_close', 'level', in_stream_level, 'nodeName', in_field,
            'groupFields', jsonb_build_array(in_field), 'rowKey', v_typed_ctx, 'values', '{}'::jsonb
        ));
    END LOOP;
END;
$$;
REVOKE ALL ON FUNCTION a_skd_emit_hierarchy_level(text[], jsonb, text, text, jsonb, text, text[], integer, integer, jsonb, jsonb, jsonb, jsonb, text, text, boolean, text[], text[], jsonb, a_skd_report_map, text, a_site_ref, a_auth_user_uuid, bigint, timestamptz, jsonb, integer, integer, jsonb) FROM PUBLIC, r1_runtime;

CREATE OR REPLACE FUNCTION a_skd_emit_group_level(
    in_refs text[],
    in_rows jsonb,
    in_group_fields text[],
    in_level_idx integer,
    in_stream_level integer,
    in_parent_ctx jsonb,
    in_resources jsonb,
    in_group_filters jsonb,
    in_order jsonb,
    in_totals_placement text,
    in_detail_mode text,
    in_include_details boolean,
    in_record_keys text[],
    in_hidden text[],
    in_kind_map jsonb,
    in_report a_skd_report_map,
    in_result_id text,
    in_site a_site_ref,
    in_user_ref a_auth_user_uuid,
    in_pg_version bigint,
    in_expires timestamptz,
    INOUT io_seq integer,
    INOUT io_stream jsonb,
    in_variant jsonb DEFAULT '{}'::jsonb,
    OUT out_kept_rows jsonb
)
LANGUAGE plpgsql AS
$$
DECLARE
    v_targets jsonb := '[]'::jsonb;
    v_field text;
    v_next_fields jsonb := '[]'::jsonb;
    v_keys text[];
    v_sort_dir text := 'asc';
    v_k text;
    v_sub_rows jsonb;
    v_ctx jsonb;
    v_typed_ctx jsonb;
    v_cell_vals jsonb;
    v_res jsonb;
    v_res_name text;
    v_res_ast jsonb;
    v_lvl_gf jsonb;
    v_gf jsonb;
    v_keep boolean;
    v_actions jsonb;
    v_tok text;
    v_child_kept jsonb;
    v_row jsonb;
    v_rec_key jsonb;
    v_rk text;
    v_sorted_details jsonb;
    v_ref_guid text;
    v_app_rules jsonb := coalesce(in_variant->'appearance', '[]'::jsonb);
    v_has_app boolean := (jsonb_typeof(v_app_rules) = 'array' AND jsonb_array_length(v_app_rules) > 0);
    v_item_app jsonb;
    v_gtype text;
    v_h_parents jsonb;
BEGIN
    out_kept_rows := '[]'::jsonb;
    IF jsonb_array_length(in_rows) = 0 THEN RETURN; END IF;

    -- Base case: no more grouping levels -> emit detail rows if requested
    IF in_level_idx > coalesce(cardinality(in_group_fields), 0) THEN
        out_kept_rows := in_rows;
        IF NOT in_include_details THEN
            RETURN;
        END IF;
        v_typed_ctx := a_skd_typed_key_obj(in_parent_ctx, in_kind_map);
        IF in_detail_mode = 'aggregated' THEN
            v_cell_vals := v_typed_ctx;
            v_actions := '{}'::jsonb;
            FOR v_res IN SELECT value FROM jsonb_array_elements(in_resources)
            LOOP
                v_res_name := v_res->>'name';
                v_cell_vals := v_cell_vals || jsonb_build_object(v_res_name, a_skd_eval_agg(a_skd_resource_ast(v_res, in_group_fields), in_rows));
                v_tok := a_skd_mint_action_token(
                    in_result_id, in_site, in_user_ref, in_report.report_code, in_pg_version,
                    'drill_down', in_parent_ctx, v_typed_ctx, NULL, v_res_name, NULL, v_targets, in_expires, '[]'::jsonb, NULL
                );
                v_actions := v_actions || jsonb_build_object(
                    v_res_name,
                    jsonb_build_object('token', v_tok, 'kind', 'drill_down', 'resourceField', v_res_name, 'allowedTargets', v_targets)
                );
            END LOOP;
            v_tok := a_skd_mint_action_token(
                in_result_id, in_site, in_user_ref, in_report.report_code, in_pg_version,
                'drill_down', in_parent_ctx, v_typed_ctx, NULL, NULL, NULL, v_targets, in_expires, '[]'::jsonb, NULL
            );
            v_actions := v_actions || jsonb_build_object(
                '_row',
                jsonb_build_object('token', v_tok, 'kind', 'drill_down', 'allowedTargets', v_targets)
            );
            v_item_app := CASE WHEN v_has_app THEN a_skd_eval_server_appearance(a_skd_enrich_group_appearance_row(v_cell_vals, in_rows), v_app_rules) ELSE '{}'::jsonb END;
            io_seq := io_seq + 1;
            io_stream := io_stream || jsonb_build_array(jsonb_build_object(
                'seq', io_seq, 'kind', 'detail', 'level', in_stream_level, 'nodeName', 'Details',
                'groupFields', '[]'::jsonb, 'rowKey', v_typed_ctx, 'values', v_cell_vals, 'actions', v_actions
            ) || CASE WHEN v_has_app THEN jsonb_build_object('appearance', v_item_app, 'serverAppearance', true) ELSE '{}'::jsonb END);
        ELSE
            v_sorted_details := a_skd_sort_rows(in_rows, in_order);
            -- SKV-08: Set-based O(N) detail batch (bulk INSERT action tokens + single jsonb_agg, ZERO O(N^2) || loops!)
            DECLARE
                v_detail_batch jsonb := '[]'::jsonb;
                v_detail_cnt integer := 0;
            BEGIN
                WITH rows_prep AS (
                    SELECT ord::integer AS ord,
                           r AS raw_row,
                           CASE WHEN cardinality(in_record_keys) > 0 THEN (
                               SELECT coalesce(jsonb_object_agg(rk, r->rk), '{}'::jsonb)
                                 FROM unnest(in_record_keys) rk
                                WHERE r ? rk
                           ) ELSE NULL END AS rec_key,
                           CASE WHEN (r ? 'ref$') AND pg_input_is_valid(r->>'ref$', 'uuid') THEN r->>'ref$' ELSE NULL END AS ref_guid,
                           a_skd_new_opaque_token('skd_') AS tok
                      FROM jsonb_array_elements(coalesce(v_sorted_details, '[]'::jsonb)) WITH ORDINALITY t(r, ord)
                ),
                ins_actions AS (
                    INSERT INTO a_skd_result_action (
                        action_token, result_id, site, user_ref, source_report_code, schema_version,
                        action_kind, context_keys, row_axis_keys, col_axis_keys, resource_field, record_key,
                        drill_fields, reference_guid, allowed_targets, expires_at
                    )
                    SELECT rp.tok, in_result_id, in_site, in_user_ref, in_report.report_code, in_pg_version,
                           CASE WHEN rp.ref_guid IS NOT NULL THEN 'open_value' ELSE 'drill_down' END,
                           coalesce(in_parent_ctx || coalesce(rp.rec_key, '{}'::jsonb), '{}'::jsonb),
                           v_typed_ctx, NULL, NULL, rp.rec_key,
                           '[]'::jsonb, rp.ref_guid, coalesce(v_targets, '[]'::jsonb), in_expires
                      FROM rows_prep rp
                    RETURNING action_token
                )
                SELECT count(*)::integer,
                       coalesce(jsonb_agg(
                           jsonb_build_object(
                               'seq', io_seq + rp.ord,
                               'kind', 'detail',
                               'level', in_stream_level,
                               'nodeName', 'Details',
                               'groupFields', '[]'::jsonb,
                               'rowKey', v_typed_ctx,
                               'values', a_skd_strip_hidden_values(rp.raw_row, in_hidden, in_kind_map),
                               'actions', jsonb_build_object(
                                   '_row',
                                   jsonb_build_object(
                                       'token', rp.tok,
                                       'kind', CASE WHEN rp.ref_guid IS NOT NULL THEN 'open_value' ELSE 'drill_down' END,
                                       'allowedTargets', v_targets,
                                       'referenceGuid', rp.ref_guid
                                   )
                               )
                           ) || CASE WHEN v_has_app THEN jsonb_build_object(
                               'appearance', a_skd_eval_server_appearance(rp.raw_row, v_app_rules),
                               'serverAppearance', true
                           ) ELSE '{}'::jsonb END
                           ORDER BY rp.ord
                       ), '[]'::jsonb)
                  INTO v_detail_cnt, v_detail_batch
                  FROM rows_prep rp;
                io_seq := io_seq + coalesce(v_detail_cnt, 0);
                IF coalesce(v_detail_cnt, 0) > 0 THEN
                    io_stream := io_stream || v_detail_batch;
                END IF;
            END;
        END IF;
        RETURN;
    END IF;

    v_field := in_group_fields[in_level_idx];

    -- SKB-13: Delegate Hierarchy / HierarchyOnly levels when configured!
    v_gtype := lower(coalesce(in_variant->'groupTypes'->>v_field, 'items'));
    IF v_gtype IN ('hierarchy', 'hierarchy_only') THEN
        v_h_parents := a_skd_resolve_hierarchy_parents(in_refs, v_field, in_rows, in_variant, in_report);
        IF v_h_parents <> '{}'::jsonb THEN
            SELECT r.io_seq, r.io_stream, r.out_kept_rows
              INTO io_seq, io_stream, out_kept_rows
              FROM a_skd_emit_hierarchy_level(
                  in_refs, in_rows, v_field, v_gtype, v_h_parents, NULL,
                  in_group_fields, in_level_idx, in_stream_level, in_parent_ctx,
                  in_resources, in_group_filters, in_order, in_totals_placement,
                  in_detail_mode, in_include_details, in_record_keys, in_hidden, in_kind_map,
                  in_report, in_result_id, in_site, in_user_ref, in_pg_version, in_expires,
                  in_variant, 0, io_seq, io_stream
              ) r;
            RETURN;
        END IF;
    END IF;

    IF in_level_idx < coalesce(cardinality(in_group_fields), 0) THEN
        SELECT coalesce(to_jsonb(in_group_fields[in_level_idx + 1 : cardinality(in_group_fields)]), '[]'::jsonb)
          INTO v_next_fields;
    END IF;

    SELECT lower(coalesce(o->>'dir', 'asc')) INTO v_sort_dir
      FROM jsonb_array_elements(coalesce(in_order, '[]'::jsonb)) o
     WHERE o->>'field' = v_field
     LIMIT 1;
    v_sort_dir := coalesce(v_sort_dir, 'asc');

    SELECT coalesce(array_agg(DISTINCT r->>v_field), ARRAY[]::text[])
      INTO v_keys
      FROM jsonb_array_elements(in_rows) r;
    v_keys := a_skd_sort_group_keys(v_keys, in_kind_map->>v_field, v_sort_dir);

    SELECT coalesce(jsonb_agg(gf), '[]'::jsonb) INTO v_lvl_gf
      FROM jsonb_array_elements(coalesce(in_group_filters, '[]'::jsonb)) gf
     WHERE gf->>'groupField' = v_field;

    FOREACH v_k IN ARRAY v_keys
    LOOP
        SELECT coalesce(jsonb_agg(r), '[]'::jsonb) INTO v_sub_rows
          FROM jsonb_array_elements(in_rows) r
         WHERE (r->>v_field) IS NOT DISTINCT FROM v_k;

        v_ctx := in_parent_ctx || jsonb_build_object(v_field, v_k);
        v_typed_ctx := a_skd_typed_key_obj(v_ctx, in_kind_map);
        v_cell_vals := jsonb_build_object(
            v_field,
            a_skd_json_to_typed_kind(to_jsonb(v_k), in_kind_map->>v_field)
        );
        FOR v_res IN SELECT value FROM jsonb_array_elements(in_resources)
        LOOP
            v_res_name := v_res->>'name';
            v_res_ast := a_skd_resource_ast(v_res, in_group_fields[1:in_level_idx]);
            v_cell_vals := v_cell_vals || jsonb_build_object(v_res_name, a_skd_eval_agg(v_res_ast, v_sub_rows));
        END LOOP;

        -- Group filter check (P11: top-level excludes from grand total; nested hides subgroup only)
        v_keep := true;
        FOR v_gf IN SELECT value FROM jsonb_array_elements(v_lvl_gf)
        LOOP
            IF NOT a_skd_row_matches_filters(v_cell_vals, jsonb_build_array(v_gf)) THEN
                v_keep := false;
            END IF;
        END LOOP;
        IF NOT v_keep THEN CONTINUE; END IF;

        out_kept_rows := out_kept_rows || v_sub_rows;
        v_item_app := CASE WHEN v_has_app THEN a_skd_eval_server_appearance(a_skd_enrich_group_appearance_row(v_cell_vals, v_sub_rows), v_app_rules) ELSE '{}'::jsonb END;

        v_actions := '{}'::jsonb;
        FOR v_res IN SELECT value FROM jsonb_array_elements(in_resources)
        LOOP
            v_res_name := v_res->>'name';
            v_tok := a_skd_mint_action_token(
                in_result_id, in_site, in_user_ref, in_report.report_code, in_pg_version,
                'drill_down', v_ctx, v_typed_ctx, NULL, v_res_name, NULL, v_targets, in_expires, v_next_fields, NULL
            );
            v_actions := v_actions || jsonb_build_object(
                v_res_name,
                jsonb_build_object(
                    'token', v_tok, 'kind', 'drill_down', 'resourceField', v_res_name,
                    'drillFields', v_next_fields, 'allowedTargets', v_targets
                )
            );
        END LOOP;
        v_tok := a_skd_mint_action_token(
            in_result_id, in_site, in_user_ref, in_report.report_code, in_pg_version,
            'drill_down', v_ctx, v_typed_ctx, NULL, NULL, NULL, v_targets, in_expires, v_next_fields, NULL
        );
        v_actions := v_actions || jsonb_build_object(
            '_row',
            jsonb_build_object('token', v_tok, 'kind', 'drill_down', 'drillFields', v_next_fields, 'allowedTargets', v_targets)
        );

        io_seq := io_seq + 1;
        io_stream := io_stream || jsonb_build_array(jsonb_build_object(
            'seq', io_seq, 'kind', 'group_open', 'level', in_stream_level, 'nodeName', v_field,
            'groupFields', jsonb_build_array(v_field), 'rowKey', v_typed_ctx, 'values', '{}'::jsonb
        ));

        io_seq := io_seq + 1;
        io_stream := io_stream || jsonb_build_array(jsonb_build_object(
            'seq', io_seq, 'kind', 'group_header', 'level', in_stream_level, 'nodeName', v_field,
            'groupFields', jsonb_build_array(v_field), 'rowKey', v_typed_ctx,
            'values', CASE WHEN in_totals_placement='begin' THEN v_cell_vals ELSE
                jsonb_build_object(v_field,v_cell_vals->v_field) END,
            'actions', CASE WHEN in_totals_placement='begin' THEN v_actions ELSE '{}' END
        ) || CASE WHEN v_has_app THEN jsonb_build_object('appearance', v_item_app, 'serverAppearance', true) ELSE '{}'::jsonb END);

        SELECT r.io_seq, r.io_stream, r.out_kept_rows
          INTO io_seq, io_stream, v_child_kept
          FROM a_skd_emit_group_level(
              in_refs, v_sub_rows, in_group_fields, in_level_idx + 1, in_stream_level + 1, v_ctx,
              in_resources, in_group_filters, in_order, in_totals_placement,
              in_detail_mode, in_include_details, in_record_keys, in_hidden, in_kind_map,
              in_report, in_result_id, in_site, in_user_ref, in_pg_version, in_expires,
              io_seq, io_stream, in_variant
          ) r;

        IF in_totals_placement = 'end' THEN
            io_seq := io_seq + 1;
            io_stream := io_stream || jsonb_build_array(jsonb_build_object(
                'seq', io_seq, 'kind', 'group_footer', 'level', in_stream_level, 'nodeName', v_field,
                'groupFields', jsonb_build_array(v_field), 'rowKey', v_typed_ctx,
                'values', v_cell_vals, 'actions', v_actions
            ) || CASE WHEN v_has_app THEN jsonb_build_object('appearance', v_item_app, 'serverAppearance', true) ELSE '{}'::jsonb END);
        END IF;

        io_seq := io_seq + 1;
        io_stream := io_stream || jsonb_build_array(jsonb_build_object(
            'seq', io_seq, 'kind', 'group_close', 'level', in_stream_level, 'nodeName', v_field,
            'groupFields', jsonb_build_array(v_field), 'rowKey', v_typed_ctx, 'values', '{}'::jsonb
        ));
    END LOOP;
END;
$$;
REVOKE ALL ON FUNCTION a_skd_emit_group_level(text[], jsonb, text[], integer, integer, jsonb, jsonb, jsonb, jsonb, text, text, boolean, text[], text[], jsonb, a_skd_report_map, text, a_site_ref, a_auth_user_uuid, bigint, timestamptz, integer, jsonb, jsonb) FROM PUBLIC, r1_runtime;

-- Half-open buckets work for both date labels and timestamps in a receiver.
CREATE OR REPLACE FUNCTION a_skd_period_bounds(v_start timestamp, v_grain text,
    OUT lo timestamp, OUT hi timestamp)
LANGUAGE plpgsql IMMUTABLE STRICT AS $$
DECLARE v_finish timestamp;
BEGIN
    IF v_grain = 'half_year' THEN
        v_start := date_trunc('year',v_start) + CASE WHEN extract(month from v_start)>6 THEN interval '6 months' ELSE interval '0' END;
        v_finish := v_start + interval '6 months';
    ELSIF v_grain = 'ten_days' THEN
        v_start := date_trunc('month',v_start) + least(2,floor((extract(day from v_start)-1)/10)) * interval '10 days';
        v_finish := least(v_start + interval '10 days', date_trunc('month',v_start) + interval '1 month');
        IF extract(day from v_start)=21 THEN v_finish := date_trunc('month',v_start)+interval '1 month'; END IF;
    ELSE
        v_start := date_trunc(v_grain,v_start);
        v_finish := v_start + CASE WHEN v_grain='quarter' THEN interval '3 months' ELSE ('1 '||v_grain)::interval END;
    END IF;
    lo := v_start;
    hi := v_finish;
END;
$$;
REVOKE ALL ON FUNCTION a_skd_period_bounds(timestamp,text) FROM PUBLIC, r1_runtime;

CREATE OR REPLACE FUNCTION a_skd_period_condition(axis text, grain text, periods jsonb)
RETURNS jsonb LANGUAGE sql IMMUTABLE AS $$
    SELECT CASE WHEN count(*)=0 THEN jsonb_build_object('field',axis,'op','in','value','[]'::jsonb)
      ELSE jsonb_build_object('kind','group','logic','or','periodGrain',grain,'items',jsonb_agg(
        jsonb_build_object('kind','group','logic','and','items',jsonb_build_array(
            jsonb_build_object('kind','cond','field',axis,'op','ge','value',jsonb_build_object('kind','timestamp','raw',lo)),
            jsonb_build_object('kind','cond','field',axis,'op','lt','value',jsonb_build_object('kind','timestamp','raw',hi))))
        ORDER BY lo)) END
    FROM jsonb_array_elements_text(periods) p
    CROSS JOIN LATERAL a_skd_period_bounds(p::timestamp,grain);
$$;
REVOKE ALL ON FUNCTION a_skd_period_condition(text,text,jsonb) FROM PUBLIC, r1_runtime;

-- Helper: emit hierarchical balance stream nodes with opaque action tokens and carry-forward flags.
CREATE OR REPLACE FUNCTION a_skd_balance_actions(
    report a_skd_report_map, result_key text, site_key a_site_ref, actor a_auth_user_uuid,
    version_no bigint, expiry timestamptz, balance jsonb, vals jsonb, ctx_keys jsonb,
    row_keys jsonb, col_keys jsonb, has_movement boolean, next_fields jsonb DEFAULT '[]'
) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE
    field_name text;
    purpose text;
    targets jsonb;
    terminal boolean;
    token text;
    actions jsonb := '{}';
BEGIN
    FOR field_name IN SELECT jsonb_object_keys(vals) UNION ALL SELECT '_row' LOOP
        purpose := balance->'purposes'->>field_name;
        IF purpose IS NULL AND field_name <> '_row' THEN CONTINUE; END IF;
        targets := '[]'::jsonb;
        -- Compare the selected slice and resource, not the displayed number.
        terminal := coalesce((balance->'lockedKeys') @> ctx_keys AND
            (field_name='_row' OR balance->>'lockedResource'=field_name),false);
        IF terminal AND NOT (has_movement AND purpose IN ('turnover','closing')) AND coalesce(next_fields,'[]')='[]' THEN CONTINUE; END IF;
        token := a_skd_mint_action_token(result_key,site_key,actor,report.report_code,version_no,
            'drill_down',ctx_keys,row_keys,col_keys,nullif(field_name,'_row'),ctx_keys,targets,expiry,next_fields,NULL);
        actions := actions || jsonb_build_object(field_name,jsonb_build_object(
            'token',token,'kind','drill_down','resourceField',nullif(field_name,'_row'),
            'balanceRole',purpose,'hasMovement',has_movement,'localTerminal',terminal,'drillFields',next_fields));
    END LOOP;
    RETURN actions;
END;
$$;
REVOKE ALL ON FUNCTION a_skd_balance_actions(a_skd_report_map,text,a_site_ref,a_auth_user_uuid,bigint,timestamptz,jsonb,jsonb,jsonb,jsonb,jsonb,boolean,jsonb) FROM PUBLIC,r1_runtime;

CREATE OR REPLACE FUNCTION a_skd_emit_balance_records(
    in_resources jsonb,
    in_level integer,
    in_parent_ctx jsonb,
    in_bal_res jsonb,
    in_report a_skd_report_map,
    in_result_id text,
    in_site a_site_ref,
    in_user_ref a_auth_user_uuid,
    in_pg_version bigint,
    in_expires timestamptz,
    INOUT io_seq integer,
    INOUT io_stream jsonb
)
LANGUAGE plpgsql AS
$$
DECLARE
    v_trow jsonb;
    v_match boolean;
    v_detail_ctx jsonb;
    v_detail_keys jsonb;
    v_detail_actions jsonb;
    v_detail_vals jsonb;
    v_fk text;
    v_app_rules jsonb := coalesce(in_bal_res->'appearance', '[]'::jsonb);
    v_has_app boolean := (jsonb_typeof(v_app_rules) = 'array' AND jsonb_array_length(v_app_rules) > 0);
    v_item_app jsonb;
    v_hidden text[];
BEGIN
    SELECT coalesce(array_agg(x), ARRAY[]::text[]) INTO v_hidden
      FROM jsonb_array_elements_text(coalesce(in_bal_res->'hiddenFields', '[]'::jsonb)) x;
    FOR v_trow IN SELECT value FROM jsonb_array_elements(coalesce(in_bal_res->'timelineRows', '[]'::jsonb))
    LOOP
        v_match := true;
        FOR v_fk IN SELECT jsonb_object_keys(in_parent_ctx)
        LOOP
            IF a_skd_filter_scalar(v_trow->'values'->v_fk) IS DISTINCT FROM (in_parent_ctx->>v_fk) THEN
                v_match := false; EXIT;
            END IF;
        END LOOP;
        IF NOT v_match THEN CONTINUE; END IF;
        v_detail_keys := v_trow->'dims' || (v_trow->'periodValues');
        SELECT jsonb_object_agg(key, a_skd_filter_scalar(value)) INTO v_detail_ctx
          FROM jsonb_each(v_detail_keys);
        v_detail_ctx := in_parent_ctx || v_detail_ctx;
        v_detail_vals := v_trow->'values';
        IF NOT (v_trow->>'hasMovement')::boolean THEN
            v_detail_vals := v_detail_vals || jsonb_build_object('status$',
                jsonb_build_object('kind','string','raw','Carry-forward (no movements)'));
        END IF;
        v_item_app := CASE WHEN v_has_app THEN a_skd_eval_server_appearance(v_detail_vals, v_app_rules) ELSE '{}'::jsonb END;
        IF cardinality(v_hidden) > 0 THEN
            v_detail_vals := v_detail_vals - v_hidden;
        END IF;
        v_detail_actions := a_skd_balance_actions(in_report,in_result_id,in_site,in_user_ref,in_pg_version,
            in_expires,in_bal_res,in_resources,v_detail_ctx,v_detail_keys,NULL,(v_trow->>'hasMovement')::boolean);
        io_seq := io_seq + 1;
        io_stream := io_stream || jsonb_build_array(jsonb_build_object(
            'seq', io_seq, 'kind', 'detail', 'level', in_level, 'nodeName', 'Details',
            'groupFields', '[]'::jsonb, 'rowKey', v_detail_keys, 'values', v_detail_vals,
            'actions', v_detail_actions
        ) || CASE WHEN v_has_app THEN jsonb_build_object('appearance', v_item_app, 'serverAppearance', true) ELSE '{}'::jsonb END);
    END LOOP;
END;
$$;
REVOKE ALL ON FUNCTION a_skd_emit_balance_records(jsonb, integer, jsonb, jsonb, a_skd_report_map, text, a_site_ref, a_auth_user_uuid, bigint, timestamptz, integer, jsonb) FROM PUBLIC, r1_runtime;

CREATE OR REPLACE FUNCTION a_skd_emit_balance_nodes(
    in_nodes jsonb,
    in_level integer,
    in_parent_ctx jsonb,
    in_bal_res jsonb,
    in_kind_map jsonb,
    in_include_details boolean,
    in_report a_skd_report_map,
    in_result_id text,
    in_site a_site_ref,
    in_user_ref a_auth_user_uuid,
    in_pg_version bigint,
    in_expires timestamptz,
    INOUT io_seq integer,
    INOUT io_stream jsonb
)
LANGUAGE plpgsql AS
$$
DECLARE
    v_targets jsonb := '[]'::jsonb;
    v_node jsonb;
    v_field_path jsonb;
    v_keys_typed jsonb;
    v_vals jsonb;
    v_raw_ctx jsonb;
    v_fk text;
    v_fv jsonb;
    v_actions jsonb;
    v_rk text;
    v_tok text;
    v_node_name text;
    v_has_movement boolean;
    v_app_rules jsonb := coalesce(in_bal_res->'appearance', '[]'::jsonb);
    v_has_app boolean := (jsonb_typeof(v_app_rules) = 'array' AND jsonb_array_length(v_app_rules) > 0);
    v_item_app jsonb;
    v_hidden text[];
BEGIN
    IF in_nodes IS NULL OR jsonb_typeof(in_nodes) <> 'array' THEN
        RETURN;
    END IF;
    SELECT coalesce(array_agg(x), ARRAY[]::text[]) INTO v_hidden
      FROM jsonb_array_elements_text(coalesce(in_bal_res->'hiddenFields', '[]'::jsonb)) x;
    FOR v_node IN SELECT value FROM jsonb_array_elements(in_nodes)
    LOOP
        v_field_path := coalesce(v_node->'fieldPath', '[]'::jsonb);
        v_node_name := coalesce(v_field_path->>0, 'Group');
        v_keys_typed := coalesce(v_node->'keys', '{}'::jsonb);
        v_raw_ctx := in_parent_ctx;
        v_vals := coalesce(v_node->'values', '{}'::jsonb);

        FOR v_fk, v_fv IN SELECT key, value FROM jsonb_each(v_keys_typed)
        LOOP
            v_raw_ctx := v_raw_ctx || jsonb_build_object(v_fk, a_skd_filter_scalar(v_fv));
            v_vals := v_vals || jsonb_build_object(v_fk, v_fv);
        END LOOP;

        -- A zero net amount may still represent several movements. Match
        -- the complete key against the movement source, never the net value.
        SELECT EXISTS (SELECT FROM jsonb_array_elements(in_bal_res->'timelineRows') t
            WHERE (t->>'hasMovement')::boolean AND NOT EXISTS (
                SELECT FROM jsonb_each_text(v_raw_ctx) k
                 WHERE a_skd_filter_scalar(t->'values'->k.key) IS DISTINCT FROM k.value))
        INTO v_has_movement;

        IF NOT v_has_movement THEN
            v_vals := v_vals || jsonb_build_object('status$', jsonb_build_object('kind', 'string', 'raw', 'Carry-forward (no movements)'));
        END IF;

        v_item_app := CASE WHEN v_has_app THEN a_skd_eval_server_appearance(
            a_skd_enrich_group_appearance_row(v_vals, coalesce(v_node->'perKeySummaries', '[]'::jsonb)),
            v_app_rules
        ) ELSE '{}'::jsonb END;
        IF cardinality(v_hidden) > 0 THEN
            v_vals := v_vals - v_hidden;
        END IF;

        v_actions := a_skd_balance_actions(in_report,in_result_id,in_site,in_user_ref,in_pg_version,in_expires,
            in_bal_res,v_node->'values',v_raw_ctx,v_keys_typed,NULL,v_has_movement);

        io_seq := io_seq + 1;
        io_stream := io_stream || jsonb_build_array(jsonb_build_object(
            'seq', io_seq, 'kind', 'group_open', 'level', in_level, 'nodeName', v_node_name,
            'groupFields', v_field_path, 'rowKey', v_keys_typed, 'values', '{}'::jsonb
        ));
        io_seq := io_seq + 1;
        io_stream := io_stream || jsonb_build_array(jsonb_build_object(
            'seq', io_seq, 'kind', 'group_header', 'level', in_level, 'nodeName', v_node_name,
            'groupFields', v_field_path, 'rowKey', v_keys_typed,
            'values', CASE WHEN in_bal_res->>'totalsPlacement'='begin' THEN v_vals ELSE v_keys_typed END,
            'actions', CASE WHEN in_bal_res->>'totalsPlacement'='begin' THEN v_actions ELSE '{}' END
        ) || CASE WHEN v_has_app THEN jsonb_build_object('appearance', v_item_app, 'serverAppearance', true) ELSE '{}'::jsonb END);

        IF jsonb_array_length(coalesce(v_node->'children', '[]'::jsonb)) > 0 THEN
            SELECT r.io_seq, r.io_stream
              INTO io_seq, io_stream
              FROM a_skd_emit_balance_nodes(
                  v_node->'children', in_level + 1, v_raw_ctx, in_bal_res, in_kind_map,
                  in_include_details, in_report, in_result_id, in_site, in_user_ref, in_pg_version, in_expires,
                  io_seq, io_stream
              ) r;
        END IF;
        IF in_include_details AND (v_node->>'leaf')::boolean THEN
            SELECT r.io_seq, r.io_stream INTO io_seq, io_stream FROM a_skd_emit_balance_records(
                v_node->'values',in_level+1,v_raw_ctx,in_bal_res,in_report,in_result_id,in_site,in_user_ref,
                in_pg_version,in_expires,io_seq,io_stream) r;
        END IF;

        IF in_bal_res->>'totalsPlacement'='end' THEN
            io_seq := io_seq+1;
            io_stream := io_stream || jsonb_build_array(jsonb_build_object(
                'seq',io_seq,'kind','group_footer','level',in_level,'nodeName',v_node_name,
                'groupFields',v_field_path,'rowKey',v_keys_typed,'values',v_vals,'actions',v_actions
            ) || CASE WHEN v_has_app THEN jsonb_build_object('appearance', v_item_app, 'serverAppearance', true) ELSE '{}'::jsonb END);
        END IF;
        io_seq := io_seq + 1;
        io_stream := io_stream || jsonb_build_array(jsonb_build_object(
            'seq', io_seq, 'kind', 'group_close', 'level', in_level, 'nodeName', v_node_name,
            'groupFields', v_field_path, 'rowKey', v_keys_typed, 'values', '{}'::jsonb
        ));
    END LOOP;
END;
$$;
REVOKE ALL ON FUNCTION a_skd_emit_balance_nodes(jsonb, integer, jsonb, jsonb, jsonb, boolean, a_skd_report_map, text, a_site_ref, a_auth_user_uuid, bigint, timestamptz, integer, jsonb) FROM PUBLIC, r1_runtime;

-- Daily register boundaries need the same history as a calendar even when
-- the report groups by dimension and does not display a calendar.
CREATE OR REPLACE FUNCTION a_skd_uses_period_history(spec jsonb)
RETURNS boolean LANGUAGE sql IMMUTABLE AS $$
    SELECT jsonb_typeof(spec->'calendarAddition')='object' OR
        (spec->>'sourceKind'='register_balance_and_turnovers'
         AND spec->>'boundaryMode'='movements_and_boundaries' AND spec->>'periodGrain'='day');
$$;
REVOKE ALL ON FUNCTION a_skd_uses_period_history(jsonb) FROM PUBLIC, r1_runtime;

DROP FUNCTION IF EXISTS a_skd_build_server_stream(jsonb, jsonb, a_skd_report_map, text, a_site_ref, a_auth_user_uuid, bigint, timestamptz) CASCADE;
-- UNF-SKD-01 + SKV2-05: Build server-side SKD chart stream items in a single O(N) GROUP BY pass
-- with proper CalculatedField/ref scalar & presentation extraction and exact NULL vs empty-string drilldown keys.
CREATE OR REPLACE FUNCTION a_skd_build_chart_stream_items(
    in_rows jsonb,
    in_variant jsonb,
    in_report a_skd_report_map,
    in_result_id text,
    in_site a_site_ref,
    in_user_ref a_auth_user_uuid,
    in_pg_version bigint,
    in_expires timestamptz,
    in_resources jsonb,
    in_kind_map jsonb
) RETURNS jsonb
LANGUAGE plpgsql AS
$$
DECLARE
    v_configs jsonb := '[]'::jsonb;
    v_cfg jsonb;
    v_items jsonb := '[]'::jsonb;
    v_chart_type text;
    v_point_field text;
    v_series_field text;
    v_val_fields text[];
    v_title text;
    v_show_legend boolean;
    v_show_values boolean;
    v_points jsonb;
    v_series jsonb;
    v_data jsonb;
    v_actions jsonb;
    v_vf text;
    v_res_obj jsonb;
    v_res_ast jsonb;
    v_field_titles jsonb;
    v_seq integer := 0;
BEGIN
    IF jsonb_typeof(in_variant->'chartConfig') = 'object' THEN
        v_configs := v_configs || jsonb_build_array(in_variant->'chartConfig');
    END IF;
    IF jsonb_typeof(in_variant->'structure') = 'array' THEN
        SELECT v_configs || coalesce(jsonb_agg(n->'chartConfig'), '[]'::jsonb)
          INTO v_configs
          FROM jsonb_array_elements(in_variant->'structure') n
         WHERE n->>'kind' = 'chart' AND jsonb_typeof(n->'chartConfig') = 'object'
           AND (jsonb_typeof(in_variant->'chartConfig') <> 'object' OR (n->'chartConfig') IS DISTINCT FROM (in_variant->'chartConfig'));
    END IF;
    IF jsonb_array_length(v_configs) = 0 THEN
        RETURN '[]'::jsonb;
    END IF;

    SELECT coalesce(jsonb_object_agg(f->>'dataPath', coalesce(f->>'title', f->>'dataPath')), '{}'::jsonb)
      INTO v_field_titles
      FROM jsonb_array_elements(coalesce(in_report.public_fields, '[]'::jsonb)) f;

    FOR v_cfg IN SELECT value FROM jsonb_array_elements(v_configs)
    LOOP
        v_chart_type := lower(coalesce(v_cfg->>'chartType', 'bar'));
        IF v_chart_type NOT IN ('bar', 'stacked_bar', 'line', 'pie', 'funnel') THEN
            v_chart_type := 'bar';
        END IF;
        v_point_field := nullif(trim(coalesce(v_cfg->>'pointField', '')), '');
        IF v_point_field IS NULL THEN CONTINUE; END IF;
        v_series_field := nullif(trim(coalesce(v_cfg->>'seriesField', '')), '');
        v_title := coalesce(nullif(v_cfg->>'title', ''), v_point_field);
        v_show_legend := coalesce((v_cfg->>'showLegend')::boolean, true);
        v_show_values := coalesce((v_cfg->>'showValues')::boolean, false);

        SELECT coalesce(array_agg(x), ARRAY[]::text[]) INTO v_val_fields
          FROM jsonb_array_elements_text(coalesce(v_cfg->'valueFields', '[]'::jsonb)) x;
        IF coalesce(cardinality(v_val_fields), 0) = 0 AND jsonb_array_length(in_resources) > 0 THEN
            v_val_fields := ARRAY[in_resources->0->>'name'];
        END IF;

        v_points := '[]'::jsonb;
        v_series := '[]'::jsonb;
        v_data := '[]'::jsonb;
        v_actions := '{}'::jsonb;

        IF v_series_field IS NOT NULL AND coalesce(cardinality(v_val_fields), 0) > 0 THEN
            v_vf := v_val_fields[1];
            SELECT res INTO v_res_obj FROM jsonb_array_elements(in_resources) res WHERE res->>'name' = v_vf LIMIT 1;
            v_res_ast := CASE WHEN v_res_obj IS NOT NULL THEN a_skd_resource_ast(v_res_obj, ARRAY[v_point_field, v_series_field])
                              ELSE jsonb_build_object('kind', 'agg', 'fn', 'sum', 'arg', jsonb_build_object('kind', 'field', 'path', v_vf)) END;

            WITH extracted AS (
                SELECT
                    r,
                    a_skd_filter_scalar(r->v_point_field) AS pt_sc,
                    CASE WHEN jsonb_typeof(r->v_point_field) = 'object' THEN nullif(r->v_point_field->>'presentation', '') ELSE NULL END AS pt_pres,
                    a_skd_filter_scalar(r->v_series_field) AS ser_sc,
                    CASE WHEN jsonb_typeof(r->v_series_field) = 'object' THEN nullif(r->v_series_field->>'presentation', '') ELSE NULL END AS ser_pres
                  FROM jsonb_array_elements(coalesce(in_rows, '[]'::jsonb)) r
            ),
            norm AS (
                SELECT
                    r,
                    (pt_sc IS NULL) AS pt_is_null,
                    CASE WHEN pt_sc IS NULL THEN '__NULL__' WHEN pt_sc = '' THEN '__EMPTY__' ELSE pt_sc END AS pt_key,
                    CASE WHEN pt_sc IS NULL THEN '(Empty)' WHEN pt_pres IS NOT NULL THEN pt_pres WHEN pt_sc = '' THEN '(Empty)' ELSE pt_sc END AS pt_label,
                    CASE WHEN pt_sc IS NULL THEN 'null'::jsonb ELSE to_jsonb(pt_sc) END AS pt_ctx,
                    (ser_sc IS NULL) AS ser_is_null,
                    CASE WHEN ser_sc IS NULL THEN '__NULL__' WHEN ser_sc = '' THEN '__EMPTY__' ELSE ser_sc END AS ser_key,
                    CASE WHEN ser_sc IS NULL THEN '(Empty)' WHEN ser_pres IS NOT NULL THEN ser_pres WHEN ser_sc = '' THEN '(Empty)' ELSE ser_sc END AS ser_label,
                    CASE WHEN ser_sc IS NULL THEN 'null'::jsonb ELSE to_jsonb(ser_sc) END AS ser_ctx
                  FROM extracted
            ),
            pt_dim AS (
                SELECT pt_key, min(pt_label) AS pt_label,
                       (row_number() OVER (ORDER BY pt_is_null DESC, pt_key) - 1)::integer AS pt_idx
                  FROM norm
                 GROUP BY pt_key, pt_is_null
            ),
            ser_dim AS (
                SELECT ser_key, min(ser_label) AS ser_label,
                       (row_number() OVER (ORDER BY ser_is_null DESC, ser_key) - 1)::integer AS ser_idx
                  FROM norm
                 GROUP BY ser_key, ser_is_null
            ),
            grouped AS (
                SELECT
                    p.pt_idx, n.pt_key, p.pt_label, n.pt_is_null, n.pt_ctx,
                    s.ser_idx, n.ser_key, s.ser_label, n.ser_is_null, n.ser_ctx,
                    a_skd_eval_agg(v_res_ast, jsonb_agg(n.r)) AS agg_val
                  FROM norm n
                  JOIN pt_dim p ON p.pt_key = n.pt_key
                  JOIN ser_dim s ON s.ser_key = n.ser_key
                 GROUP BY p.pt_idx, n.pt_key, p.pt_label, n.pt_is_null, n.pt_ctx,
                          s.ser_idx, n.ser_key, s.ser_label, n.ser_is_null, n.ser_ctx
            ),
            minted AS MATERIALIZED (
                SELECT
                    g.pt_idx, g.pt_key, g.pt_label,
                    g.ser_idx, g.ser_key, g.ser_label,
                    g.agg_val,
                    (g.ser_idx::text || ':' || g.pt_idx::text) AS act_key,
                    coalesce(CASE WHEN g.agg_val->>'raw' ~ '^-?[0-9]+(\.[0-9]+)?$' THEN (g.agg_val->>'raw')::numeric ELSE 0 END, 0) AS num_val,
                    a_skd_mint_action_token(
                        in_result_id, in_site, in_user_ref, in_report.report_code, in_pg_version,
                        'drill_down',
                        jsonb_build_object(v_point_field, g.pt_ctx, v_series_field, g.ser_ctx),
                        jsonb_build_object(v_point_field, CASE WHEN g.pt_is_null THEN jsonb_build_object('kind', 'null', 'raw', NULL) ELSE a_skd_json_to_typed_kind(g.pt_ctx, in_kind_map->>v_point_field) END),
                        jsonb_build_object(v_series_field, CASE WHEN g.ser_is_null THEN jsonb_build_object('kind', 'null', 'raw', NULL) ELSE a_skd_json_to_typed_kind(g.ser_ctx, in_kind_map->>v_series_field) END),
                        v_vf, NULL, '[]'::jsonb, in_expires, '[]'::jsonb, NULL
                    ) AS tok
                  FROM grouped g
            )
            SELECT
                coalesce((SELECT jsonb_agg(jsonb_build_object('key', pt_key, 'label', pt_label) ORDER BY pt_idx) FROM pt_dim), '[]'::jsonb),
                coalesce((SELECT jsonb_agg(jsonb_build_object('key', ser_key, 'label', ser_label, 'valueField', v_vf) ORDER BY ser_idx) FROM ser_dim), '[]'::jsonb),
                coalesce(jsonb_agg(jsonb_build_object(
                    'seriesKey', ser_key,
                    'seriesLabel', ser_label,
                    'pointKey', pt_key,
                    'pointLabel', pt_label,
                    'valueField', v_vf,
                    'value', agg_val,
                    'numericValue', num_val,
                    'actionKey', act_key
                ) ORDER BY ser_idx, pt_idx), '[]'::jsonb),
                coalesce(jsonb_object_agg(act_key, jsonb_build_object(
                    'token', tok, 'kind', 'drill_down', 'resourceField', v_vf
                )), '{}'::jsonb)
              INTO v_points, v_series, v_data, v_actions
              FROM minted;
        ELSIF coalesce(cardinality(v_val_fields), 0) > 0 THEN
            WITH extracted AS (
                SELECT
                    r,
                    a_skd_filter_scalar(r->v_point_field) AS pt_sc,
                    CASE WHEN jsonb_typeof(r->v_point_field) = 'object' THEN nullif(r->v_point_field->>'presentation', '') ELSE NULL END AS pt_pres
                  FROM jsonb_array_elements(coalesce(in_rows, '[]'::jsonb)) r
            ),
            norm AS (
                SELECT
                    r,
                    (pt_sc IS NULL) AS pt_is_null,
                    CASE WHEN pt_sc IS NULL THEN '__NULL__' WHEN pt_sc = '' THEN '__EMPTY__' ELSE pt_sc END AS pt_key,
                    CASE WHEN pt_sc IS NULL THEN '(Empty)' WHEN pt_pres IS NOT NULL THEN pt_pres WHEN pt_sc = '' THEN '(Empty)' ELSE pt_sc END AS pt_label,
                    CASE WHEN pt_sc IS NULL THEN 'null'::jsonb ELSE to_jsonb(pt_sc) END AS pt_ctx
                  FROM extracted
            ),
            pt_groups AS (
                SELECT
                    pt_key,
                    min(pt_label) AS pt_label,
                    pt_is_null,
                    pt_ctx,
                    (row_number() OVER (ORDER BY pt_is_null DESC, pt_key) - 1)::integer AS pt_idx,
                    jsonb_agg(r) AS grp_rows
                  FROM norm
                 GROUP BY pt_key, pt_is_null, pt_ctx
            ),
            val_series AS (
                SELECT
                    (u.ord - 1)::integer AS ser_idx,
                    u.vf,
                    coalesce(v_field_titles->>u.vf, u.vf) AS ser_label,
                    coalesce(
                        (SELECT a_skd_resource_ast(res, ARRAY[v_point_field])
                           FROM jsonb_array_elements(in_resources) res
                          WHERE res->>'name' = u.vf
                          LIMIT 1),
                        jsonb_build_object('kind', 'agg', 'fn', 'sum', 'arg', jsonb_build_object('kind', 'field', 'path', u.vf))
                    ) AS res_ast
                  FROM unnest(v_val_fields) WITH ORDINALITY u(vf, ord)
            ),
            grouped AS (
                SELECT
                    p.pt_idx, p.pt_key, p.pt_label, p.pt_is_null, p.pt_ctx,
                    s.ser_idx, s.vf, s.ser_label,
                    a_skd_eval_agg(s.res_ast, p.grp_rows) AS agg_val
                  FROM pt_groups p
                 CROSS JOIN val_series s
            ),
            minted AS MATERIALIZED (
                SELECT
                    g.pt_idx, g.pt_key, g.pt_label,
                    g.ser_idx, g.vf, g.ser_label,
                    g.agg_val,
                    (g.ser_idx::text || ':' || g.pt_idx::text) AS act_key,
                    coalesce(CASE WHEN g.agg_val->>'raw' ~ '^-?[0-9]+(\.[0-9]+)?$' THEN (g.agg_val->>'raw')::numeric ELSE 0 END, 0) AS num_val,
                    a_skd_mint_action_token(
                        in_result_id, in_site, in_user_ref, in_report.report_code, in_pg_version,
                        'drill_down',
                        jsonb_build_object(v_point_field, g.pt_ctx),
                        jsonb_build_object(v_point_field, CASE WHEN g.pt_is_null THEN jsonb_build_object('kind', 'null', 'raw', NULL) ELSE a_skd_json_to_typed_kind(g.pt_ctx, in_kind_map->>v_point_field) END),
                        NULL,
                        g.vf, NULL, '[]'::jsonb, in_expires, '[]'::jsonb, NULL
                    ) AS tok
                  FROM grouped g
            )
            SELECT
                coalesce((SELECT jsonb_agg(jsonb_build_object('key', pt_key, 'label', pt_label) ORDER BY pt_idx) FROM pt_groups), '[]'::jsonb),
                coalesce((SELECT jsonb_agg(jsonb_build_object('key', vf, 'label', ser_label, 'valueField', vf) ORDER BY ser_idx) FROM val_series), '[]'::jsonb),
                coalesce(jsonb_agg(jsonb_build_object(
                    'seriesKey', vf,
                    'seriesLabel', ser_label,
                    'pointKey', pt_key,
                    'pointLabel', pt_label,
                    'valueField', vf,
                    'value', agg_val,
                    'numericValue', num_val,
                    'actionKey', act_key
                ) ORDER BY ser_idx, pt_idx), '[]'::jsonb),
                coalesce(jsonb_object_agg(act_key, jsonb_build_object(
                    'token', tok, 'kind', 'drill_down', 'resourceField', vf
                )), '{}'::jsonb)
              INTO v_points, v_series, v_data, v_actions
              FROM minted;
        END IF;

        v_seq := v_seq + 1;
        v_items := v_items || jsonb_build_array(jsonb_build_object(
            'seq', v_seq,
            'kind', 'chart',
            'level', 0,
            'nodeName', v_title,
            'groupFields', CASE WHEN v_series_field IS NOT NULL THEN jsonb_build_array(v_point_field, v_series_field) ELSE jsonb_build_array(v_point_field) END,
            'values', '{}'::jsonb,
            'chartData', jsonb_build_object(
                'chartType', v_chart_type,
                'title', v_title,
                'seriesField', v_series_field,
                'pointField', v_point_field,
                'valueFields', to_jsonb(v_val_fields),
                'showLegend', v_show_legend,
                'showValues', v_show_values,
                'points', v_points,
                'series', v_series,
                'data', v_data
            ),
            'actions', v_actions
        ));
    END LOOP;
    RETURN v_items;
END;
$$;
REVOKE ALL ON FUNCTION a_skd_build_chart_stream_items(jsonb, jsonb, a_skd_report_map, text, a_site_ref, a_auth_user_uuid, bigint, timestamptz, jsonb, jsonb) FROM PUBLIC, r1_runtime;

DROP FUNCTION IF EXISTS a_skd_build_server_stream(jsonb, jsonb, a_skd_report_map, text, a_site_ref, a_auth_user_uuid, bigint, timestamptz, jsonb);
CREATE OR REPLACE FUNCTION a_skd_build_server_stream(
    in_refs text[],
    in_rows jsonb,
    in_variant jsonb,
    in_report a_skd_report_map,
    in_result_id text,
    in_site a_site_ref,
    in_user_ref a_auth_user_uuid,
    in_pg_version bigint,
    in_expires timestamptz,
    in_params jsonb DEFAULT '{}'::jsonb
) RETURNS jsonb
LANGUAGE plpgsql AS
$$
DECLARE
    v_hidden text[];
    v_record_keys text[];
    v_kind_map jsonb;
    v_resources jsonb := coalesce(in_variant->'calculationResources',in_variant->'resources', '[]'::jsonb);
    v_res jsonb;
    v_res_name text;
    v_res_ast jsonb;
    v_groups_arr text[];
    v_detail_mode text := coalesce(in_variant->>'detailMode', 'records');
    v_include_details boolean := coalesce((in_variant->>'includeDetails')::boolean, true);
    v_totals_placement text := coalesce(in_variant->>'totalsPlacement', 'begin');
    v_pivot_obj jsonb := CASE WHEN jsonb_typeof(in_variant->'pivot') = 'object' THEN in_variant->'pivot' ELSE NULL END;
    v_pivot_row_field text := v_pivot_obj->>'rowField';
    v_pivot_col_field text := v_pivot_obj->>'colField';
    v_group_filters jsonb := coalesce(in_variant->'groupFilters', '[]'::jsonb);
    v_order jsonb := coalesce(in_variant->'order', '[]'::jsonb);
    v_visible_cols text[];
    v_stream jsonb := '[]'::jsonb;
    v_seq integer := 0;
    v_grand_vals jsonb := '{}'::jsonb;
    v_grand_tok text;
    v_targets jsonb := '[]'::jsonb;
    v_kept_rows jsonb := '[]'::jsonb;
    v_actions jsonb;
    v_tok text;
    v_pivot_rows text[];
    v_pivot_cols text[];
    v_pr text;
    v_pc text;
    v_g2_rows jsonb;
    v_cell_vals jsonb;
    v_ctx jsonb;
    v_row_key_typed jsonb;
    v_col_key_typed jsonb;
    v_row_dir text;
    v_col_dir text;
    v_bal_res jsonb;
    v_bal_spec jsonb;
    v_bal_groups jsonb;
    v_bal_cal jsonb;
    v_bal_cols text[];
    v_chart_items jsonb := '[]'::jsonb;
BEGIN
    SELECT coalesce(array_agg(DISTINCT x), ARRAY[]::text[]) INTO v_hidden
      FROM jsonb_array_elements_text(coalesce(in_report.hidden_fields, '[]'::jsonb) || coalesce(in_variant->'hiddenFields', '[]'::jsonb)) x;
    SELECT coalesce(array_agg(x), ARRAY[]::text[]) INTO v_record_keys
      FROM jsonb_array_elements_text(coalesce(in_variant->'recordKeyFields', '[]'::jsonb)) x;
    SELECT coalesce(array_agg(x), ARRAY[]::text[]) INTO v_groups_arr
      FROM jsonb_array_elements_text(coalesce(in_variant->'groupFields', '[]'::jsonb)) x;
    v_kind_map := a_skd_build_field_kind_map(in_report.public_fields);
    -- An unchecked aggregate may still be a public grouping column.
    v_visible_cols := a_skd_compute_visible_columns(in_report, in_variant, v_hidden || ARRAY(
        SELECT jsonb_array_elements_text(in_variant->'hiddenResources') EXCEPT SELECT unnest(v_groups_arr)
    ));
    v_hidden := v_hidden || ARRAY(SELECT jsonb_array_elements_text(in_variant->'hiddenResources'));
    IF jsonb_array_length(in_rows)>0 THEN
        FOR v_res_name IN
            SELECT unnest(v_groups_arr || v_record_keys)
            UNION SELECT v_pivot_row_field
            UNION SELECT v_pivot_col_field
            UNION SELECT pf->>'dataPath' FROM jsonb_array_elements(in_report.public_fields) pf
                  WHERE pf->>'dataPath'=ANY(v_visible_cols) AND NOT coalesce((pf->>'isCalculated')::boolean,false)
        LOOP
            IF v_res_name IS NOT NULL AND NOT (in_rows->0 ? v_res_name) THEN
                RAISE EXCEPTION 'Missing query column for report field %',v_res_name;
            END IF;
        END LOOP;
    END IF;

    -- -----------------------------------------------------------------------
    -- MODE 1: Balance / Periodization (delegates to 4800-skd-balance.sql)
    -- -----------------------------------------------------------------------
    IF in_variant ? 'balanceConfig' AND jsonb_typeof(in_variant->'balanceConfig') = 'object' THEN
        DECLARE
            v_typed_rows jsonb := '[]'::jsonb;
            v_tr jsonb;
            v_tk text;
            v_tv jsonb;
            v_row jsonb;
            v_overall_obj jsonb;
            v_bf jsonb;
            v_period text;
            v_dimensions text[];
            v_movements jsonb;
            v_key_fields text[];
            v_turn_field text;
            v_flow_fields text[] := a_skd_balance_flow_fields(in_variant->'balanceConfig');
            v_part record;
            v_moved boolean;
            v_has_rows boolean;
            v_purposes jsonb;
            v_regular jsonb := '[]';
            v_record_periods jsonb := '[]';
            v_windows jsonb := coalesce(in_variant->'lockedPeriods','[]');
            v_condition jsonb;
            v_axis text;
            v_bucket text;
            v_period_groups jsonb;
        BEGIN
            v_bal_spec := in_variant->'balanceConfig' || jsonb_build_object(
                'keyEnd',in_variant->'keyEnd',
                'lockedPeriods', v_windows || coalesce(in_variant->'calendarFilters','[]'));
            IF jsonb_array_length(v_order)>0 THEN
                v_bal_spec := v_bal_spec || jsonb_build_object('displayOrder',v_order);
            END IF;
            IF v_pivot_obj IS NOT NULL THEN
                v_bal_spec := v_bal_spec || jsonb_build_object('pivot',jsonb_build_object(
                    'rowFields',jsonb_build_array(v_pivot_row_field),'colFields',jsonb_build_array(v_pivot_col_field)));
            END IF;
            SELECT jsonb_object_agg(f->>'dataPath',coalesce(d->'role'->>'balanceType','turnover'))
              INTO v_purposes FROM jsonb_array_elements(v_bal_spec->'formulas') f
              LEFT JOIN jsonb_array_elements(v_bal_spec->'fields') d ON d->>'field'=f->>'dataPath';
            SELECT f->>'field' INTO v_period FROM jsonb_array_elements(v_bal_spec->'fields') f
             WHERE f->'role'->>'periodNumber' IS NOT NULL ORDER BY (f->'role'->>'periodNumber')::int LIMIT 1;
            SELECT array_agg(f->>'field') INTO v_dimensions FROM jsonb_array_elements(v_bal_spec->'fields') f
             WHERE (f->'role'->>'dimension')::boolean;
            IF NOT in_variant ? 'groupFields' THEN v_groups_arr := v_dimensions[1:1]; END IF;
            IF a_skd_between_ticks(in_variant,in_params) THEN
                v_movements := '{}';
            ELSIF v_bal_spec ? 'movementSourceSql' THEN
                v_movements := a_execute_rls_skd_query(v_bal_spec->>'movementSourceSql', current_schema(),
                    a_skd_register_query_parameters(in_variant,in_params), 1000000,
                    CASE WHEN in_variant->>'queryLanguage' = 'onec' THEN 2 ELSE NULL END);
                IF (v_movements->>'overflow')::boolean THEN RAISE EXCEPTION 'Too many movements to classify boundaries'; END IF;
                SELECT array_agg(f->>'field' ORDER BY f->>'field') INTO v_key_fields
                  FROM jsonb_array_elements(v_bal_spec->'fields') f
                 WHERE (f->'role'->>'dimension')::boolean OR f->'role'->>'periodNumber' IS NOT NULL;
                SELECT coalesce(jsonb_object_agg(a_skd_movement_key(a_skd_project_row(r, in_report.public_fields),
                       v_key_fields,v_kind_map),true), '{}') INTO v_movements
                  FROM jsonb_array_elements(v_movements->'rows') r;
            END IF;
            -- SKV-08: Set-based O(N) balance typed row construction (no O(N^2) || jsonb_build_array loop!)
            DECLARE
                v_flow_nulls jsonb := '{}'::jsonb;
                v_use_gap_mask boolean := (jsonb_typeof(v_bal_spec->'calendarAddition') = 'object' AND v_movements IS NOT NULL);
            BEGIN
                IF v_use_gap_mask AND coalesce(cardinality(v_flow_fields), 0) > 0 THEN
                    SELECT coalesce(jsonb_object_agg(f, a_skd_typed_null()), '{}'::jsonb)
                      INTO v_flow_nulls
                      FROM unnest(v_flow_fields) f;
                END IF;
                WITH typed_base AS (
                    SELECT ord,
                           (
                               SELECT coalesce(jsonb_object_agg(e.key, a_skd_json_to_typed_kind(e.value, v_kind_map->>e.key)), '{}'::jsonb)
                                 FROM jsonb_each(r) e
                           ) AS tr
                      FROM jsonb_array_elements(coalesce(in_rows, '[]'::jsonb)) WITH ORDINALITY t(r, ord)
                ),
                masked AS (
                    SELECT ord,
                           CASE
                               WHEN v_use_gap_mask AND NOT (v_movements ? a_skd_movement_key(tr, v_key_fields, v_kind_map))
                               THEN tr || v_flow_nulls
                               ELSE tr
                           END AS tr
                      FROM typed_base
                )
                SELECT coalesce(jsonb_agg(jsonb_build_object(
                    'values', tr,
                    'exactTimestamp', tr->v_period->>'raw'
                ) ORDER BY ord), '[]'::jsonb)
                  INTO v_typed_rows
                  FROM masked;
            END;

            SELECT jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
                'fields', jsonb_build_array(g),
                'groupType', nullif(in_variant->'groupTypes'->>g, ''),
                'hierarchyParents', CASE WHEN lower(coalesce(in_variant->'groupTypes'->>g, '')) IN ('hierarchy', 'hierarchy_only')
                                         THEN nullif(a_skd_resolve_hierarchy_parents(in_refs, g, in_rows, in_variant, in_report), '{}'::jsonb)
                                         ELSE NULL END,
                'conditions', (SELECT jsonb_agg(c) FROM jsonb_array_elements(v_group_filters) c
                    WHERE (i > 1 OR in_variant->'groupTypes'->>g IN ('hierarchy','hierarchy_only'))
                      AND c->>'groupField'=g AND coalesce((c->>'use')::boolean,true))
            )) ORDER BY i)
              INTO v_bal_groups FROM unnest(v_groups_arr) WITH ORDINALITY levels(g,i);
            v_bal_spec := v_bal_spec || jsonb_build_object('groupFilters',v_group_filters);
            v_bal_spec := v_bal_spec || jsonb_build_object('groupLevels', coalesce(v_bal_groups,'[]'));
            IF jsonb_typeof(v_bal_spec->'calendarAddition') = 'object' THEN
                v_bal_cal := v_bal_spec->'calendarAddition';
                IF coalesce(v_bal_cal->>'begin', '') = '' THEN
                    v_bal_cal := v_bal_cal || jsonb_build_object(
                        'begin',
                        in_params->>(v_bal_spec->>'beginParameter')
                    );
                END IF;
                IF coalesce(v_bal_cal->>'end', '') = '' THEN
                    v_bal_cal := v_bal_cal || jsonb_build_object(
                        'end',
                        in_params->>(v_bal_spec->>'endParameter')
                    );
                END IF;
                v_bal_spec := v_bal_spec || jsonb_build_object('calendarAddition', v_bal_cal);
            END IF;

            -- Supply bounds without closing an open register parameter. A
            -- group condition can add candidate dates, never filter records.
            IF a_skd_uses_period_history(v_bal_spec) AND v_kind_map->>v_period='date'
               AND coalesce(v_bal_cal->>'grain',v_bal_spec->>'periodGrain')='day'
               AND (v_bal_cal->>'begin' IS NULL OR v_bal_cal->>'end' IS NULL) THEN
                SELECT coalesce(jsonb_agg(c),'[]') INTO v_period_groups
                  FROM jsonb_array_elements(v_group_filters) c
                 WHERE c->>'groupField'=v_period AND c->>'field'=v_period
                   AND coalesce((c->>'use')::boolean,true);
                IF v_bal_spec->'lockedPeriods'<>'[]' OR v_period_groups<>'[]' THEN
                    v_bal_spec := v_bal_spec || jsonb_build_object('daySelection',jsonb_build_object(
                        'axis',v_period, 'groupConditions',v_period_groups, 'limit',in_report.row_limit,
                        'begin',coalesce(v_bal_cal->>'begin',in_params->>(v_bal_spec->>'beginParameter')),
                        'end',coalesce(v_bal_cal->>'end',in_params->>(v_bal_spec->>'endParameter'))));
                END IF;
            END IF;
            v_bal_spec := v_bal_spec || jsonb_build_object('rows', v_typed_rows);
            v_bal_res := a_skd_compute_balance_stream(v_bal_spec);
            IF NOT coalesce((v_bal_res->>'ok')::boolean, false) THEN
                RAISE EXCEPTION 'SKD balance computation failed: %', coalesce(v_bal_res->'diagnostics', '[]'::jsonb)::text;
            END IF;

            -- Keep the calendar predicate separate from record filters. A
            -- balance receiver needs the earlier states, a movements receiver
            -- must test each real timestamp against the union of intervals.
            FOR v_condition IN SELECT value FROM jsonb_array_elements(v_bal_res->'admittedFilters') LOOP
                v_axis := v_condition->>'field';
                IF EXISTS (SELECT FROM jsonb_array_elements(v_bal_spec->'fields') f
                         WHERE f->>'field'=v_axis AND f->'role'->>'periodNumber' IS NOT NULL) THEN
                    v_bucket := coalesce(v_bal_spec->'validationOptions'->'periodGrains'->>v_axis,
                        v_bal_spec->'calendarAddition'->>'grain',v_bal_spec->>'periodGrain');
                    IF v_bucket IS NULL THEN RAISE SQLSTATE 'P2001' USING MESSAGE='Missing period grain for '||v_axis; END IF;
                    v_windows := v_windows || jsonb_build_array(a_skd_period_condition(v_axis,v_bucket,v_condition->'value'));
                ELSE
                    v_regular := v_regular || jsonb_build_array(v_condition);
                END IF;
            END LOOP;
            UPDATE a_skd_result_instance
               SET effective_filters=effective_filters || v_regular,
                   effective_settings=effective_settings || jsonb_build_object('lockedPeriods',v_windows,'keyEnd',v_bal_res->'keyEnd')
             WHERE result_id=in_result_id;
            -- Report the actual surviving buckets, including padded days. Keep
            -- the original record expression for subsequent drills. A record
            -- filter must not force the group-filter detail layout.
            IF in_variant->'calendarFilters' <> '[]' THEN
                SELECT jsonb_build_array(a_skd_period_condition(v_period, coalesce(v_bal_cal->>'grain',v_bal_spec->>'periodGrain'),
                    jsonb_agg(DISTINCT t->'values'->v_period->>'raw'))) INTO v_record_periods
                  FROM jsonb_array_elements(v_bal_res->'timelineRows') t;
            END IF;
            v_bal_res := jsonb_set(v_bal_res,'{admittedFilters}',v_regular || v_windows || v_record_periods);
            SELECT jsonb_set(v_bal_res, '{timelineRows}', coalesce(jsonb_agg(t || jsonb_build_object(
                'hasMovement', NOT (t->>'isPadded')::boolean AND
                    (v_movements IS NULL OR v_movements ? a_skd_movement_key(t->'values',v_key_fields,v_kind_map)))
                    ORDER BY idx), '[]'))
              INTO v_bal_res FROM jsonb_array_elements(v_bal_res->'timelineRows') WITH ORDINALITY AS a(t,idx);

            v_bal_res := v_bal_res || jsonb_build_object('purposes',v_purposes,'totalsPlacement',v_totals_placement,
                'lockedKeys',in_variant->'lockedKeys','lockedResource',in_variant->'lockedResource',
                'appearance',coalesce(in_variant->'appearance','[]'::jsonb),
                'hiddenFields',to_jsonb(v_hidden));
            -- Build header columns from group fields + formulas
            v_bal_cols := ARRAY[]::text[];
            IF v_include_details AND EXISTS (
                SELECT 1 FROM jsonb_array_elements(coalesce(v_bal_spec->'fields', '[]'::jsonb)) f
                 WHERE f->'role'->>'periodNumber' IS NOT NULL
            ) THEN
                SELECT coalesce(array_agg(f->>'field'), ARRAY[]::text[]) INTO v_bal_cols
                  FROM jsonb_array_elements(coalesce(v_bal_spec->'fields', '[]'::jsonb)) f
                 WHERE f->'role'->>'periodNumber' IS NOT NULL;
            END IF;
            FOREACH v_tk IN ARRAY (v_groups_arr || CASE WHEN v_include_details THEN v_dimensions ELSE ARRAY[]::text[] END)
            LOOP
                IF NOT (v_tk = ANY(v_bal_cols)) THEN
                    v_bal_cols := array_append(v_bal_cols, v_tk);
                END IF;
            END LOOP;
            FOR v_bf IN SELECT value FROM jsonb_array_elements(coalesce(in_variant->'shownResources',in_variant->'resources','[]'))
            LOOP
                IF in_variant->>'balanceRole'='opening'
                   AND EXISTS (SELECT FROM jsonb_array_elements(v_bal_res->'timelineRows') e WHERE (e->>'hasMovement')::boolean)
                   AND v_purposes->>(v_bf->>'dataPath') <> 'opening' THEN CONTINUE; END IF;
                IF NOT ((v_bf->>'dataPath') = ANY(v_bal_cols)) THEN
                    v_bal_cols := array_append(v_bal_cols, v_bf->>'dataPath');
                END IF;
            END LOOP;
            v_bal_cols := array_append(v_bal_cols, 'status$');

            v_seq := 1;
            v_stream := jsonb_build_array(jsonb_build_object(
                'seq', 1, 'kind', 'header', 'level', 0, 'nodeName', 'Header',
                'groupFields', '[]'::jsonb, 'columns', to_jsonb(v_bal_cols), 'values', '{}'::jsonb
            ));

            IF v_bal_res->'timelineRows'='[]' THEN
                RETURN jsonb_build_object('stream',v_stream,'admittedFilters',v_bal_res->'admittedFilters');
            END IF;
            IF v_pivot_obj IS NOT NULL THEN
                v_stream := jsonb_build_array(jsonb_build_object('kind','header','seq',1,'level',0,'nodeName','Pivot',
                    'groupFields',jsonb_build_array(v_pivot_row_field,v_pivot_col_field),
                    'columns',to_jsonb(v_bal_cols),'values','{}'::jsonb));
                FOR v_row IN SELECT value FROM jsonb_array_elements(v_bal_res->'pivot'->'colHeaders') LOOP
                    v_seq := v_seq+1;
                    v_stream := v_stream || jsonb_build_array(jsonb_build_object('kind','pivot_header','seq',v_seq,'level',0,
                        'nodeName',v_pivot_col_field,'groupFields',jsonb_build_array(v_pivot_col_field),
                        'colKey',v_row->'keys','values',v_row->'keys'));
                END LOOP;
                FOR v_part IN
                    SELECT 'both' axis, r->'rowKeys' rk, r->'colKeys' ck, r->'values' vals
                      FROM jsonb_array_elements(v_bal_res->'pivot'->'cells') r
                    UNION ALL
                    SELECT 'row', r->'keys',NULL,r->'totals' FROM jsonb_array_elements(v_bal_res->'pivot'->'rowHeaders') r
                    UNION ALL
                    SELECT 'column',NULL,r->'keys',r->'totals' FROM jsonb_array_elements(v_bal_res->'pivot'->'colHeaders') r
                LOOP
                    SELECT jsonb_object_agg(key,a_skd_filter_scalar(value)) INTO v_ctx
                      FROM jsonb_each(coalesce(v_part.rk,'{}') || coalesce(v_part.ck,'{}'));
                    SELECT count(*)>0, coalesce(bool_or((t->>'hasMovement')::boolean),false) INTO v_has_rows,v_moved
                      FROM jsonb_array_elements(v_bal_res->'timelineRows') t
                     WHERE NOT EXISTS (SELECT FROM jsonb_each_text(v_ctx) k
                              WHERE a_skd_filter_scalar(t->'values'->k.key) IS DISTINCT FROM k.value);
                    v_actions := CASE WHEN v_has_rows THEN a_skd_balance_actions(in_report,in_result_id,in_site,
                        in_user_ref,in_pg_version,in_expires,v_bal_res,v_part.vals,v_ctx,v_part.rk,v_part.ck,v_moved) ELSE '{}' END;
                    v_seq := v_seq+1;
                    v_stream := v_stream || jsonb_build_array(jsonb_build_object('kind','pivot_row','seq',v_seq,
                        'level',1,'nodeName','Pivot','groupFields',jsonb_build_array(v_pivot_row_field,v_pivot_col_field),
                        'axis',v_part.axis,'rowKey',v_part.rk,'colKey',v_part.ck,'values',v_part.vals,'actions',v_actions));
                END LOOP;
            ELSIF cardinality(v_groups_arr)=0 THEN
                SELECT r.io_seq, r.io_stream INTO v_seq, v_stream FROM a_skd_emit_balance_records(
                    v_bal_res->'overall',1,'{}',v_bal_res,in_report,in_result_id,in_site,in_user_ref,
                    in_pg_version,in_expires,v_seq,v_stream) r;
            ELSE
                SELECT r.io_seq, r.io_stream INTO v_seq, v_stream FROM a_skd_emit_balance_nodes(
                    v_bal_res->'groups', 1, '{}'::jsonb, v_bal_res, v_kind_map,
                    v_include_details, in_report, in_result_id, in_site, in_user_ref, in_pg_version, in_expires,
                    v_seq, v_stream) r;
            END IF;
            v_overall_obj := coalesce(v_bal_res->'overall','{}');
            v_actions := a_skd_balance_actions(in_report,in_result_id,in_site,in_user_ref,in_pg_version,in_expires,
                v_bal_res,v_overall_obj,'{}',NULL,NULL,
                EXISTS (SELECT FROM jsonb_array_elements(v_bal_res->'timelineRows') t WHERE (t->>'hasMovement')::boolean),
                to_jsonb(v_dimensions[1:1]));
            v_seq := v_seq + 1;
            v_stream := v_stream || jsonb_build_array(jsonb_build_object(
                'seq', v_seq, 'kind', 'total', 'level', 0, 'nodeName', 'Total',
                'groupFields', '[]'::jsonb, 'values', v_overall_obj, 'actions', v_actions
            ));

            -- NOTE: No raw internal balanceResult dump in user stream (SKDN-01a).
            v_chart_items := a_skd_build_chart_stream_items(
                in_rows, in_variant, in_report, in_result_id, in_site, in_user_ref, in_pg_version, in_expires, v_resources, v_kind_map
            );
            IF jsonb_array_length(v_chart_items) > 0 THEN
                v_stream := v_chart_items || v_stream;
            END IF;
            RETURN jsonb_build_object('stream', v_stream,'admittedFilters',v_bal_res->'admittedFilters');
        END;
    END IF;

    -- -----------------------------------------------------------------------
    -- MODE 2: 2D Pivot (rows x cols) with typed keys, row/col totals & ALL resources
    -- -----------------------------------------------------------------------
    IF v_pivot_row_field IS NOT NULL AND v_pivot_col_field IS NOT NULL THEN
        -- Test each axis against its own totals before intersecting the
        -- admitted sets. The same keys constrain every subsequent drill.
        IF jsonb_array_length(v_group_filters)>0 THEN
            DECLARE
                axis_name text;
                conditions jsonb;
                allowed jsonb;
                restrictions jsonb := '[]';
                bucket record;
            BEGIN
                FOREACH axis_name IN ARRAY ARRAY[v_pivot_row_field,v_pivot_col_field] LOOP
                    SELECT jsonb_agg(c) INTO conditions FROM jsonb_array_elements(v_group_filters) c
                     WHERE c->>'groupField'=axis_name AND coalesce((c->>'use')::boolean,true);
                    IF conditions IS NULL THEN CONTINUE; END IF;
                    allowed := '[]';
                    FOR bucket IN SELECT r->axis_name AS key,jsonb_agg(r) AS rows
                        FROM jsonb_array_elements(in_rows) r GROUP BY 1
                    LOOP
                        v_cell_vals := jsonb_build_object(axis_name,bucket.key);
                        FOR v_res IN SELECT value FROM jsonb_array_elements(v_resources) LOOP
                            v_cell_vals := v_cell_vals || jsonb_build_object(v_res->>'name',
                                a_skd_eval_agg(a_skd_resource_ast(v_res,ARRAY[axis_name]),bucket.rows));
                        END LOOP;
                        IF a_skd_row_matches_filters(v_cell_vals,conditions) THEN
                            allowed := allowed || jsonb_build_array(bucket.key);
                        END IF;
                    END LOOP;
                    restrictions := restrictions || jsonb_build_array(
                        jsonb_build_object('field',axis_name,'op','in','value',allowed));
                END LOOP;
                SELECT coalesce(jsonb_agg(r),'[]') INTO in_rows
                  FROM jsonb_array_elements(in_rows) r WHERE a_skd_row_matches_filters(r,restrictions);
                UPDATE a_skd_result_instance SET effective_filters = effective_filters || restrictions
                 WHERE result_id=in_result_id;
            END;
        END IF;
        SELECT lower(coalesce(o->>'dir', 'asc')) INTO v_row_dir
          FROM jsonb_array_elements(v_order) o WHERE o->>'field' = v_pivot_row_field LIMIT 1;
        SELECT lower(coalesce(o->>'dir', 'asc')) INTO v_col_dir
          FROM jsonb_array_elements(v_order) o WHERE o->>'field' = v_pivot_col_field LIMIT 1;

        SELECT coalesce(array_agg(DISTINCT r->>v_pivot_row_field), ARRAY[]::text[])
          INTO v_pivot_rows FROM jsonb_array_elements(in_rows) r WHERE r ? v_pivot_row_field;
        SELECT coalesce(array_agg(DISTINCT r->>v_pivot_col_field), ARRAY[]::text[])
          INTO v_pivot_cols FROM jsonb_array_elements(in_rows) r WHERE r ? v_pivot_col_field;

        v_pivot_rows := a_skd_sort_group_keys(v_pivot_rows, v_kind_map->>v_pivot_row_field, coalesce(v_row_dir, 'asc'));
        v_pivot_cols := a_skd_sort_group_keys(v_pivot_cols, v_kind_map->>v_pivot_col_field, coalesce(v_col_dir, 'asc'));

        v_seq := 1;
        v_stream := jsonb_build_array(jsonb_build_object(
            'seq', 1, 'kind', 'header', 'level', 0, 'nodeName', 'Pivot',
            'groupFields', jsonb_build_array(v_pivot_row_field, v_pivot_col_field),
            'columns', to_jsonb(v_visible_cols), 'values', '{}'::jsonb
        ));

        -- Emit pivot_header for every column key (typed colKey)
        FOREACH v_pc IN ARRAY v_pivot_cols
        LOOP
            v_col_key_typed := jsonb_build_object(v_pivot_col_field, a_skd_json_to_typed_kind(to_jsonb(v_pc), v_kind_map->>v_pivot_col_field));
            v_seq := v_seq + 1;
            v_stream := v_stream || jsonb_build_array(jsonb_build_object(
                'seq', v_seq, 'kind', 'pivot_header', 'level', 0, 'nodeName', v_pivot_col_field,
                'groupFields', jsonb_build_array(v_pivot_col_field),
                'colKey', v_col_key_typed, 'values', v_col_key_typed
            ));
        END LOOP;

        -- Emit intersection cells (axis: 'both') preserving empty intersections (e.g. B/Y)
        FOREACH v_pr IN ARRAY v_pivot_rows
        LOOP
            v_row_key_typed := jsonb_build_object(v_pivot_row_field, a_skd_json_to_typed_kind(to_jsonb(v_pr), v_kind_map->>v_pivot_row_field));
            FOREACH v_pc IN ARRAY v_pivot_cols
            LOOP
                v_col_key_typed := jsonb_build_object(v_pivot_col_field, a_skd_json_to_typed_kind(to_jsonb(v_pc), v_kind_map->>v_pivot_col_field));
                SELECT coalesce(jsonb_agg(r), '[]'::jsonb) INTO v_g2_rows
                  FROM jsonb_array_elements(in_rows) r
                 WHERE (r->>v_pivot_row_field) IS NOT DISTINCT FROM v_pr
                   AND (r->>v_pivot_col_field) IS NOT DISTINCT FROM v_pc;

                v_cell_vals := v_row_key_typed || v_col_key_typed;
                v_ctx := jsonb_build_object(v_pivot_row_field, v_pr, v_pivot_col_field, v_pc);
                v_actions := '{}'::jsonb;
                FOR v_res IN SELECT value FROM jsonb_array_elements(v_resources)
                LOOP
                    v_res_name := v_res->>'name';
                    v_res_ast := a_skd_resource_ast(v_res, ARRAY[v_pivot_row_field, v_pivot_col_field]);
                    v_cell_vals := v_cell_vals || jsonb_build_object(
                        v_res_name,
                        CASE WHEN jsonb_array_length(v_g2_rows) = 0 THEN a_skd_typed_null() ELSE a_skd_eval_agg(v_res_ast, v_g2_rows) END
                    );
                    v_tok := a_skd_mint_action_token(
                        in_result_id, in_site, in_user_ref, in_report.report_code, in_pg_version,
                        'drill_down', v_ctx, v_row_key_typed, v_col_key_typed, v_res_name, NULL, v_targets, in_expires, '[]'::jsonb, NULL
                    );
                    v_actions := v_actions || jsonb_build_object(
                        v_res_name,
                        jsonb_build_object('token', v_tok, 'kind', 'drill_down', 'resourceField', v_res_name, 'allowedTargets', v_targets)
                    );
                END LOOP;
                v_seq := v_seq + 1;
                v_stream := v_stream || jsonb_build_array(jsonb_build_object(
                    'seq', v_seq, 'kind', 'pivot_row', 'level', 1, 'nodeName', 'Pivot',
                    'groupFields', jsonb_build_array(v_pivot_row_field, v_pivot_col_field),
                    'axis', 'both', 'rowKey', v_row_key_typed, 'colKey', v_col_key_typed,
                    'values', v_cell_vals, 'actions', v_actions,
                    'isEmptyIntersection', (jsonb_array_length(v_g2_rows) = 0)
                ) || CASE WHEN jsonb_typeof(in_variant->'appearance') = 'array' AND jsonb_array_length(in_variant->'appearance') > 0
                          THEN jsonb_build_object(
                              'appearance', a_skd_eval_server_appearance(a_skd_enrich_group_appearance_row(v_cell_vals, v_g2_rows), in_variant->'appearance'),
                              'serverAppearance', true
                          ) ELSE '{}'::jsonb END);
            END LOOP;

            -- Row total (axis: 'row')
            SELECT coalesce(jsonb_agg(r), '[]'::jsonb) INTO v_g2_rows
              FROM jsonb_array_elements(in_rows) r
             WHERE (r->>v_pivot_row_field) IS NOT DISTINCT FROM v_pr;
            v_cell_vals := v_row_key_typed;
            v_ctx := jsonb_build_object(v_pivot_row_field, v_pr);
            v_actions := '{}'::jsonb;
            FOR v_res IN SELECT value FROM jsonb_array_elements(v_resources)
            LOOP
                v_res_name := v_res->>'name';
                v_cell_vals := v_cell_vals || jsonb_build_object(v_res_name, a_skd_eval_agg(a_skd_resource_ast(v_res, ARRAY[v_pivot_row_field]), v_g2_rows));
                v_tok := a_skd_mint_action_token(
                    in_result_id, in_site, in_user_ref, in_report.report_code, in_pg_version,
                    'drill_down', v_ctx, v_row_key_typed, NULL, v_res_name, NULL, v_targets, in_expires, '[]'::jsonb, NULL
                );
                v_actions := v_actions || jsonb_build_object(
                    v_res_name,
                    jsonb_build_object('token', v_tok, 'kind', 'drill_down', 'resourceField', v_res_name, 'allowedTargets', v_targets)
                );
            END LOOP;
            v_seq := v_seq + 1;
            v_stream := v_stream || jsonb_build_array(jsonb_build_object(
                'seq', v_seq, 'kind', 'pivot_row', 'level', 1, 'nodeName', v_pivot_row_field,
                'groupFields', jsonb_build_array(v_pivot_row_field),
                'axis', 'row', 'rowKey', v_row_key_typed, 'colKey', NULL,
                'values', v_cell_vals, 'actions', v_actions
            ) || CASE WHEN jsonb_typeof(in_variant->'appearance') = 'array' AND jsonb_array_length(in_variant->'appearance') > 0
                      THEN jsonb_build_object(
                          'appearance', a_skd_eval_server_appearance(a_skd_enrich_group_appearance_row(v_cell_vals, v_g2_rows), in_variant->'appearance'),
                          'serverAppearance', true
                      ) ELSE '{}'::jsonb END);
        END LOOP;

        -- Column totals (axis: 'column')
        FOREACH v_pc IN ARRAY v_pivot_cols
        LOOP
            v_col_key_typed := jsonb_build_object(v_pivot_col_field, a_skd_json_to_typed_kind(to_jsonb(v_pc), v_kind_map->>v_pivot_col_field));
            SELECT coalesce(jsonb_agg(r), '[]'::jsonb) INTO v_g2_rows
              FROM jsonb_array_elements(in_rows) r
             WHERE (r->>v_pivot_col_field) IS NOT DISTINCT FROM v_pc;
            v_cell_vals := v_col_key_typed;
            v_ctx := jsonb_build_object(v_pivot_col_field, v_pc);
            v_actions := '{}'::jsonb;
            FOR v_res IN SELECT value FROM jsonb_array_elements(v_resources)
            LOOP
                v_res_name := v_res->>'name';
                v_cell_vals := v_cell_vals || jsonb_build_object(v_res_name, a_skd_eval_agg(a_skd_resource_ast(v_res, ARRAY[v_pivot_col_field]), v_g2_rows));
                v_tok := a_skd_mint_action_token(
                    in_result_id, in_site, in_user_ref, in_report.report_code, in_pg_version,
                    'drill_down', v_ctx, NULL, v_col_key_typed, v_res_name, NULL, v_targets, in_expires, '[]'::jsonb, NULL
                );
                v_actions := v_actions || jsonb_build_object(
                    v_res_name,
                    jsonb_build_object('token', v_tok, 'kind', 'drill_down', 'resourceField', v_res_name, 'allowedTargets', v_targets)
                );
            END LOOP;
            v_seq := v_seq + 1;
            v_stream := v_stream || jsonb_build_array(jsonb_build_object(
                'seq', v_seq, 'kind', 'pivot_row', 'level', 1, 'nodeName', v_pivot_col_field,
                'groupFields', jsonb_build_array(v_pivot_col_field),
                'axis', 'column', 'rowKey', NULL, 'colKey', v_col_key_typed,
                'values', v_cell_vals, 'actions', v_actions
            ) || CASE WHEN jsonb_typeof(in_variant->'appearance') = 'array' AND jsonb_array_length(in_variant->'appearance') > 0
                      THEN jsonb_build_object(
                          'appearance', a_skd_eval_server_appearance(a_skd_enrich_group_appearance_row(v_cell_vals, v_g2_rows), in_variant->'appearance'),
                          'serverAppearance', true
                      ) ELSE '{}'::jsonb END);
        END LOOP;

        -- Grand total
        v_actions := '{}'::jsonb;
        FOR v_res IN SELECT value FROM jsonb_array_elements(v_resources)
        LOOP
            v_res_name := v_res->>'name';
            v_grand_vals := v_grand_vals || jsonb_build_object(
                v_res_name,
                CASE WHEN jsonb_array_length(in_rows) = 0 THEN a_skd_typed_null() ELSE a_skd_eval_agg(a_skd_resource_ast(v_res, ARRAY[]::text[], true), in_rows) END
            );
            v_grand_tok := a_skd_mint_action_token(
                in_result_id, in_site, in_user_ref, in_report.report_code, in_pg_version,
                'drill_down', '{}'::jsonb, NULL, NULL, v_res_name, NULL, v_targets, in_expires, '[]'::jsonb, NULL
            );
            v_actions := v_actions || jsonb_build_object(
                v_res_name,
                jsonb_build_object('token', v_grand_tok, 'kind', 'drill_down', 'resourceField', v_res_name, 'allowedTargets', v_targets)
            );
        END LOOP;
        v_seq := v_seq + 1;
        v_stream := v_stream || jsonb_build_array(jsonb_build_object(
            'seq', v_seq, 'kind', 'total', 'level', 0, 'nodeName', 'Total',
            'groupFields', '[]'::jsonb, 'values', v_grand_vals, 'actions', v_actions
        ));
        v_chart_items := a_skd_build_chart_stream_items(
            in_rows, in_variant, in_report, in_result_id, in_site, in_user_ref, in_pg_version, in_expires, v_resources, v_kind_map
        );
        IF jsonb_array_length(v_chart_items) > 0 THEN
            v_stream := v_chart_items || v_stream;
        END IF;
        RETURN jsonb_build_object('stream', v_stream);
    END IF;

    -- -----------------------------------------------------------------------
    -- MODE 3: Flat or Recursive N-Level Hierarchical Grouping
    -- -----------------------------------------------------------------------
    v_seq := 1;
    v_stream := jsonb_build_array(jsonb_build_object(
        'seq', 1, 'kind', 'header', 'level', 0, 'nodeName', 'Header',
        'groupFields', '[]'::jsonb, 'columns', to_jsonb(v_visible_cols), 'values', '{}'::jsonb
    ));

    SELECT r.io_seq, r.io_stream, r.out_kept_rows
      INTO v_seq, v_stream, v_kept_rows
      FROM a_skd_emit_group_level(
          in_refs, in_rows, v_groups_arr, 1, 1, '{}'::jsonb,
          v_resources, v_group_filters, v_order, v_totals_placement,
          v_detail_mode, v_include_details, v_record_keys, v_hidden, v_kind_map,
          in_report, in_result_id, in_site, in_user_ref, in_pg_version, in_expires,
          v_seq, v_stream, in_variant
      ) r;

    -- Only the outer group's predicate changes the population of the grand
    -- total. Keep its admitted keys server-side, independently of later layouts.
    IF jsonb_array_length(v_kept_rows) < jsonb_array_length(in_rows) THEN
        UPDATE a_skd_result_instance SET effective_filters = effective_filters || jsonb_build_array(
            jsonb_build_object('field', v_groups_arr[1], 'op', 'in', 'value',
                (SELECT coalesce(jsonb_agg(DISTINCT r->v_groups_arr[1]),'[]') FROM jsonb_array_elements(v_kept_rows) r)))
        WHERE result_id = in_result_id;
    END IF;

    -- Grand total (empty result yields typed null, NEVER fabricated 0!)
    v_actions := '{}'::jsonb;
    FOR v_res IN SELECT value FROM jsonb_array_elements(v_resources)
    LOOP
        v_res_name := v_res->>'name';
        v_grand_vals := v_grand_vals || jsonb_build_object(
            v_res_name,
            CASE WHEN jsonb_array_length(v_kept_rows) = 0 THEN a_skd_typed_null() ELSE a_skd_eval_agg(a_skd_resource_ast(v_res, ARRAY[]::text[], true), v_kept_rows) END
        );
        v_grand_tok := a_skd_mint_action_token(
            in_result_id, in_site, in_user_ref, in_report.report_code, in_pg_version,
            'drill_down', '{}'::jsonb, NULL, NULL, v_res_name, NULL, v_targets, in_expires, '[]'::jsonb, NULL
        );
        v_actions := v_actions || jsonb_build_object(
            v_res_name,
            jsonb_build_object('token', v_grand_tok, 'kind', 'drill_down', 'resourceField', v_res_name, 'allowedTargets', v_targets)
        );
    END LOOP;
    v_grand_tok := a_skd_mint_action_token(
        in_result_id, in_site, in_user_ref, in_report.report_code, in_pg_version,
        'drill_down', '{}'::jsonb, NULL, NULL, NULL, NULL, v_targets, in_expires, '[]'::jsonb, NULL
    );
    v_actions := v_actions || jsonb_build_object(
        '_row',
        jsonb_build_object('token', v_grand_tok, 'kind', 'drill_down', 'allowedTargets', v_targets)
    );
    v_seq := v_seq + 1;
    v_stream := v_stream || jsonb_build_array(jsonb_build_object(
        'seq', v_seq, 'kind', 'total', 'level', 0, 'nodeName', 'Total',
        'groupFields', '[]'::jsonb, 'values', v_grand_vals, 'actions', v_actions
    ));

    -- UNF-SKD-01: Prepend any SKD chart stream items (with server-minted drill-down action tokens)
    v_chart_items := a_skd_build_chart_stream_items(
        v_kept_rows, in_variant, in_report, in_result_id, in_site, in_user_ref, in_pg_version, in_expires, v_resources, v_kind_map
    );
    IF jsonb_array_length(v_chart_items) > 0 THEN
        v_stream := v_chart_items || v_stream;
    END IF;

    RETURN jsonb_build_object('stream', v_stream);
END;
$$;
REVOKE ALL ON FUNCTION a_skd_build_server_stream(text[], jsonb, jsonb, a_skd_report_map, text, a_site_ref, a_auth_user_uuid, bigint, timestamptz, jsonb) FROM PUBLIC, r1_runtime;

-- ---------------------------------------------------------------------------
-- 6. Main Server Entry Procedure: a_call_skd_report
-- ---------------------------------------------------------------------------

-- Keep predicate-only aggregates and their action handles off the wire.
CREATE OR REPLACE FUNCTION a_skd_visible_stream(items jsonb, variant jsonb) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE omitted text[] := ARRAY(SELECT jsonb_array_elements_text(variant->'hiddenResources'));
BEGIN
    IF variant->>'showGrandTotal'='false' THEN
        SELECT coalesce(jsonb_agg(i ORDER BY n),'[]') INTO items
          FROM jsonb_array_elements(items) WITH ORDINALITY a(i,n) WHERE i->>'kind'<>'total';
    END IF;
    IF cardinality(omitted)=0 THEN RETURN items; END IF;
    RETURN (SELECT coalesce(jsonb_agg(item || jsonb_build_object('values',((item->'values')-omitted) ||
        CASE WHEN item->>'kind' IN ('group_header','group_footer') THEN
            coalesce((SELECT jsonb_object_agg(key,value) FROM jsonb_each(item->'rowKey')
                WHERE key=ANY(omitted) AND item->'groupFields' ? key),'{}')
            ELSE '{}' END) ||
        CASE WHEN item ? 'actions' THEN jsonb_build_object('actions',(item->'actions')-omitted) ELSE '{}' END ORDER BY n),'[]')
        FROM jsonb_array_elements(items) WITH ORDINALITY t(item,n));
END;
$$;
REVOKE ALL ON FUNCTION a_skd_visible_stream(jsonb,jsonb) FROM PUBLIC, r1_runtime;

-- Only conjuncts independent of the main date may discard history. A mixed
-- OR or NOT must be evaluated as a unit on the completed calendar.
CREATE OR REPLACE FUNCTION a_skd_calendar_predicates(filters jsonb, axis text,
    OUT early jsonb, OUT late jsonb)
LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE
    item jsonb;
    child record;
BEGIN
    early := '[]';
    late := '[]';
    FOR item IN SELECT value FROM jsonb_array_elements(filters) LOOP
        IF NOT coalesce((item->>'use')::boolean,true) THEN CONTINUE; END IF;
        IF item->>'kind'='group' THEN
            SELECT * INTO child FROM a_skd_calendar_predicates(item->'items',axis);
            IF coalesce(item->>'logic','and')='and' THEN
                early := early || child.early;
                late := late || child.late;
                CONTINUE;
            ELSIF child.late <> '[]' THEN
                late := late || jsonb_build_array(item);
                CONTINUE;
            END IF;
        ELSIF item->>'field'=axis THEN
            late := late || jsonb_build_array(item);
            CONTINUE;
        END IF;
        early := early || jsonb_build_array(item);
    END LOOP;
END $$;
REVOKE ALL ON FUNCTION a_skd_calendar_predicates(jsonb,text) FROM PUBLIC, r1_runtime;

-- SKV-08: Pure per-row helper so a_skd_prepare_report_rows runs in O(N) via single-pass jsonb_agg (ZERO O(N^2) || loops!)
CREATE OR REPLACE FUNCTION a_skd_prepare_single_row(
    in_rec jsonb,
    in_public_fields jsonb,
    in_calc_fields jsonb,
    in_state_only boolean,
    in_pairs jsonb,
    in_flow_fields text[]
) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE AS
$$
DECLARE
    rec jsonb := a_skd_project_row(in_rec, in_public_fields);
    v_cf jsonb;
    v_cpath text;
    v_cval jsonb;
    opening text;
    closing text;
    turnover text;
BEGIN
    IF jsonb_typeof(in_calc_fields) = 'array' AND jsonb_array_length(in_calc_fields) > 0 THEN
        FOR v_cf IN SELECT value FROM jsonb_array_elements(in_calc_fields) LOOP
            v_cpath := coalesce(v_cf->>'dataPath', v_cf->>'path', v_cf->>'field');
            IF v_cpath IS NULL THEN CONTINUE; END IF;
            BEGIN
                v_cval := a_skd_eval_row(v_cf->'calcAst', rec);
            EXCEPTION WHEN others THEN
                v_cval := a_skd_typed_null();
            END;
            rec := rec || jsonb_build_object(v_cpath, v_cval);
        END LOOP;
    END IF;
    IF in_state_only THEN
        FOR opening, closing IN SELECT key, value FROM jsonb_each_text(coalesce(in_pairs, '{}'::jsonb)) LOOP
            rec := rec || jsonb_build_object(opening, rec->closing);
        END LOOP;
        IF in_flow_fields IS NOT NULL THEN
            FOREACH turnover IN ARRAY in_flow_fields LOOP
                rec := rec || jsonb_build_object(turnover, NULL);
            END LOOP;
        END IF;
    END IF;
    RETURN rec;
END;
$$;
REVOKE ALL ON FUNCTION a_skd_prepare_single_row(jsonb, jsonb, jsonb, boolean, jsonb, text[]) FROM PUBLIC, r1_runtime;

-- The diagnostic rows and their count still describe matching source records.
-- The balance calculation alone can use the additional, RLS-checked history.
-- SKV-08: Set-based O(N) projection + CalculatedFields + filtering via jsonb_agg (eliminates O(N^2) || jsonb_build_array!).
CREATE OR REPLACE FUNCTION a_skd_prepare_report_rows(source_rows jsonb, report a_skd_report_map,
    variant jsonb, filters jsonb, params jsonb,
    OUT filtered jsonb, OUT history jsonb, OUT calendar_filters jsonb)
LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE
    spec jsonb := variant->'balanceConfig';
    axis text;
    early jsonb;
    state_only boolean := a_skd_between_ticks(variant,params);
    pairs jsonb := '{}'::jsonb;
    v_flow_fields text[] := NULL;
    v_calc_fields jsonb := '[]'::jsonb;
    v_need_history boolean := false;
    v_lim integer := greatest(coalesce(report.row_limit, 50000), 1) + 1;
BEGIN
    filtered := '[]'::jsonb;
    calendar_filters := '[]'::jsonb;
    IF state_only THEN
        IF spec->>'boundaryMode'='movements' THEN RETURN; END IF;
        SELECT coalesce(jsonb_object_agg(o->>'field',c->>'field'), '{}'::jsonb) INTO pairs
          FROM jsonb_array_elements(spec->'fields') o
          JOIN jsonb_array_elements(spec->'fields') c
            ON o->'role'->>'balanceGroup'=c->'role'->>'balanceGroup'
         WHERE o->'role'->>'balanceType'='opening' AND c->'role'->>'balanceType'='closing';
        v_flow_fields := a_skd_balance_flow_fields(spec);
    END IF;
    IF a_skd_uses_period_history(spec) THEN
        SELECT f->>'field' INTO axis FROM jsonb_array_elements(spec->'fields') f
         WHERE f->'role'->>'periodNumber' IS NOT NULL
         ORDER BY (f->'role'->>'periodNumber')::int LIMIT 1;
        IF a_skd_build_field_kind_map(report.public_fields)->>axis='date' THEN
            SELECT p.early, p.late INTO early, calendar_filters FROM a_skd_calendar_predicates(filters,axis) p;
            IF calendar_filters <> '[]' THEN
                v_need_history := true;
                history := '[]'::jsonb;
                early := early || a_skd_typed_filters(coalesce(report.fixed_settings->'filter','[]'),report.public_fields);
            END IF;
        END IF;
    END IF;

    SELECT coalesce(jsonb_agg(f), '[]'::jsonb) INTO v_calc_fields
      FROM jsonb_array_elements(coalesce(report.public_fields, '[]'::jsonb)) f
     WHERE coalesce((f->>'isCalculated')::boolean, false) = true
       AND jsonb_typeof(f->'calcAst') = 'object';

    IF v_need_history THEN
        WITH prepared AS (
            SELECT ord,
                   a_skd_prepare_single_row(r, report.public_fields, v_calc_fields, state_only, pairs, v_flow_fields) AS rec
              FROM jsonb_array_elements(coalesce(source_rows, '[]'::jsonb)) WITH ORDINALITY t(r, ord)
        ),
        hist_lim AS (
            SELECT ord, rec FROM prepared
             WHERE a_skd_row_matches_filters(rec, early, params)
             ORDER BY ord
             LIMIT v_lim
        ),
        filt_lim AS (
            SELECT ord, rec FROM prepared
             WHERE a_skd_row_matches_filters(rec, filters, params)
             ORDER BY ord
             LIMIT v_lim
        )
        SELECT coalesce((SELECT jsonb_agg(rec ORDER BY ord) FROM filt_lim), '[]'::jsonb),
               coalesce((SELECT jsonb_agg(rec ORDER BY ord) FROM hist_lim), '[]'::jsonb)
          INTO filtered, history;
    ELSE
        WITH prepared AS (
            SELECT ord,
                   a_skd_prepare_single_row(r, report.public_fields, v_calc_fields, state_only, pairs, v_flow_fields) AS rec
              FROM jsonb_array_elements(coalesce(source_rows, '[]'::jsonb)) WITH ORDINALITY t(r, ord)
        ),
        filt_lim AS (
            SELECT ord, rec FROM prepared
             WHERE a_skd_row_matches_filters(rec, filters, params)
             ORDER BY ord
             LIMIT v_lim
        )
        SELECT coalesce(jsonb_agg(rec ORDER BY ord), '[]'::jsonb)
          INTO filtered
          FROM filt_lim;
    END IF;
END $$;
REVOKE ALL ON FUNCTION a_skd_prepare_report_rows(jsonb,a_skd_report_map,jsonb,jsonb,jsonb) FROM PUBLIC, r1_runtime;

-- A compose hook belongs to this configuration and has exactly one callable contract.
CREATE OR REPLACE FUNCTION a_skd_check_compose_hook(in_name text) RETURNS void
LANGUAGE plpgsql STABLE AS $$
BEGIN
    IF in_name IS NULL THEN RETURN; END IF;
    IF in_name !~ '^[a-z_][a-z0-9_$]{0,62}$' OR left(in_name,2)='a_' THEN
        RAISE SQLSTATE 'P2001' USING MESSAGE='Invalid report compose hook name.';
    END IF;
    IF NOT EXISTS (
        SELECT FROM pg_catalog.pg_proc p
         WHERE p.oid=to_regprocedure(format('%I.%I(%I.a_ctx,jsonb)',current_schema(),in_name,current_schema()))
           AND p.prokind='f' AND p.prorettype='jsonb'::regtype AND NOT p.proretset AND NOT p.prosecdef
    ) THEN
        RAISE SQLSTATE 'P2001' USING MESSAGE='Expected a configuration compose function (a_ctx,jsonb) returning jsonb.';
    END IF;
END $$;
REVOKE ALL ON FUNCTION a_skd_check_compose_hook(text) FROM PUBLIC, r1_runtime;

-- A custom stream bypasses query execution, never field visibility or the output limit.
CREATE OR REPLACE FUNCTION a_skd_check_hook_stream(rep a_skd_report_map, settings jsonb, response jsonb)
RETURNS integer LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE
    items jsonb := response->'stream';
    item jsonb;
    chart jsonb;
    allowed text[];
    item_count integer;
BEGIN
    IF jsonb_typeof(items) IS DISTINCT FROM 'array' OR (response ? 'rowCount' AND
        (jsonb_typeof(response->'rowCount') <> 'number' OR NOT pg_input_is_valid(response->>'rowCount','integer'))) THEN
        RAISE SQLSTATE 'P2001' USING MESSAGE='Invalid custom report stream or row count.';
    END IF;
    item_count := coalesce((response->>'rowCount')::integer,jsonb_array_length(items));
    IF item_count<0 OR greatest(item_count,jsonb_array_length(items))>rep.row_limit THEN
        RAISE SQLSTATE 'P2001' USING MESSAGE='Custom report stream exceeds the report row limit.';
    END IF;
    SELECT ARRAY(SELECT path FROM (
        SELECT coalesce(f->>'dataPath',f->>'path',f->>'field') AS path
          FROM jsonb_array_elements(rep.public_fields) f WHERE NOT coalesce((f->>'isHiddenKey')::boolean,false)
        UNION SELECT coalesce(res->>'dataPath',res->>'name') FROM jsonb_array_elements(settings->'resources') res
         WHERE NOT EXISTS (SELECT FROM jsonb_array_elements(rep.public_fields) f
             WHERE (f->>'isHiddenKey')::boolean AND coalesce(f->>'dataPath',f->>'path',f->>'field')=coalesce(res->>'dataPath',res->>'name'))
    ) fields WHERE path IS NOT NULL AND NOT (coalesce(rep.hidden_fields,'[]') ||
        coalesce(settings->'hiddenFields','[]') || coalesce(settings->'hiddenResources','[]')) ? path) INTO allowed;
    FOR item IN SELECT value FROM jsonb_array_elements(items) LOOP
        IF jsonb_typeof(item->'values') IS DISTINCT FROM 'object'
            OR jsonb_typeof(item->'groupFields') IS DISTINCT FROM 'array'
            OR jsonb_typeof(item->'nodeName') IS DISTINCT FROM 'string'
            OR jsonb_typeof(item->'seq') IS DISTINCT FROM 'number'
            OR jsonb_typeof(item->'level') IS DISTINCT FROM 'number'
            OR (item - ARRAY['seq','kind','level','nodeName','groupFields','axis','rowKey','colKey','values',
                'chartData','appearance','serverAppearance','templateArea','detailNodeId','isEmptyIntersection','columns']) <> '{}'
            OR coalesce(item->>'kind','') NOT IN ('header','filter_banner','group_open',
               'group_header','group_footer','group_close','detail','pivot_header','pivot_row','chart','total')
            OR jsonb_typeof(item->'rowKey') NOT IN ('null','object') OR jsonb_typeof(item->'colKey') NOT IN ('null','object')
            OR jsonb_typeof(item->'chartData') NOT IN ('null','object') THEN
            RAISE SQLSTATE 'P2001' USING MESSAGE='Invalid custom report stream item.';
        END IF;
        chart := item->'chartData';
        IF EXISTS (
            SELECT FROM (
                SELECT jsonb_object_keys(item->'values') AS field
                UNION ALL SELECT jsonb_object_keys(nullif(item->'rowKey','null'))
                UNION ALL SELECT jsonb_object_keys(nullif(item->'colKey','null'))
                UNION ALL SELECT jsonb_array_elements_text(item->'groupFields')
                UNION ALL SELECT jsonb_array_elements_text(item->'columns')
                UNION ALL SELECT jsonb_object_keys((item->'appearance')-'*'::text)
                UNION ALL SELECT chart->>'pointField' WHERE chart->>'pointField' IS NOT NULL
                UNION ALL SELECT chart->>'seriesField' WHERE chart->>'seriesField' IS NOT NULL
                UNION ALL SELECT jsonb_array_elements_text(chart->'valueFields')
                UNION ALL SELECT datum->>'valueField' FROM jsonb_array_elements(chart->'data') datum
                UNION ALL SELECT series->>'valueField' FROM jsonb_array_elements(chart->'series') series
            ) keys WHERE (field=ANY(allowed)) IS NOT TRUE
        ) THEN
            RAISE SQLSTATE 'P2001' USING MESSAGE='Custom report stream contains an unavailable field.';
        END IF;
    END LOOP;
    RETURN item_count;
EXCEPTION WHEN data_exception THEN
    RAISE SQLSTATE 'P2001' USING MESSAGE='Invalid custom report stream.';
END $$;
REVOKE ALL ON FUNCTION a_skd_check_hook_stream(a_skd_report_map,jsonb,jsonb) FROM PUBLIC, r1_runtime;

CREATE OR REPLACE PROCEDURE a_skd_apply_compose_hook(
    IN ctx a_ctx, IN rep a_skd_report_map, IN variant_name text, INOUT settings jsonb,
    INOUT params jsonb, INOUT query_params jsonb, INOUT filters jsonb, OUT response jsonb, OUT custom_count integer
) LANGUAGE plpgsql AS $$
DECLARE
    hook_name text := rep.default_settings->>'onComposeResultHook';
    err text;
    k text;
    v jsonb;
    def jsonb;
BEGIN
    response := '{}';
    custom_count := NULL;
    IF hook_name IS NULL THEN RETURN; END IF;
    PERFORM a_skd_check_compose_hook(hook_name);
    EXECUTE format('SELECT %I.%I($1,$2)',current_schema(),hook_name) INTO response
        USING ctx, jsonb_build_object('reportCode',rep.report_code,'variantName',variant_name,
            'parameters',a_skd_typed_parameters(rep,params),'filters',filters,'standardProcessing',true);
    IF jsonb_typeof(response) IS DISTINCT FROM 'object' OR jsonb_typeof(response->'standardProcessing')<>'boolean'
       OR jsonb_typeof(response->'extraFilters')<>'array' OR jsonb_typeof(response->'extraParameters')<>'object'
       OR jsonb_typeof(response->'objectDataSets')<>'object' THEN
        RAISE SQLSTATE 'P2001' USING MESSAGE='Invalid report compose hook response.';
    END IF;
    IF EXISTS (SELECT FROM jsonb_each(response->'objectDataSets') ds WHERE jsonb_typeof(ds.value)<>'array') THEN
        RAISE SQLSTATE 'P2001' USING MESSAGE='Expected an array of rows for each report object data set.';
    END IF;
    IF response ? 'extraFilters' THEN
        err := a_skd_validate_filters(response->'extraFilters',rep.public_fields);
        IF err IS NOT NULL THEN RAISE SQLSTATE 'P2001' USING MESSAGE=err; END IF;
        filters := filters || a_skd_typed_filters(response->'extraFilters',rep.public_fields);
    END IF;
    IF response ? 'extraParameters' THEN
        FOR k,v IN SELECT * FROM jsonb_each(response->'extraParameters') LOOP
            SELECT p INTO def FROM jsonb_array_elements(rep.parameters) p WHERE p->>'name'=k;
            IF def IS NULL THEN RAISE SQLSTATE 'P2001' USING MESSAGE=format('Unknown report parameter %s.',k); END IF;
            v := a_skd_parameter_value(def,v);
            IF params->k IS NOT DISTINCT FROM v THEN CONTINUE; END IF;
            IF (def->>'useRestriction')::boolean OR settings->'lockedParameters' ? k OR EXISTS (
                SELECT FROM jsonb_array_elements(rep.fixed_settings->'parameters') f WHERE f->>'name'=k
            ) THEN
                RAISE SQLSTATE 'P2001' USING MESSAGE=format('Cannot change locked report parameter %s.',k);
            END IF;
            params := params || jsonb_build_object(k,v);
            -- Balance drill-down can have narrower query boundaries than the displayed period.
            query_params := query_params || jsonb_build_object(k,v);
        END LOOP;
        PERFORM a_skd_check_parameters(rep,settings,params);
        settings := settings || jsonb_build_object('parameters',a_skd_typed_parameters(rep,params));
    END IF;
    IF response->>'standardProcessing'='false' THEN
        custom_count := a_skd_check_hook_stream(rep,settings,response);
    END IF;
END $$;
REVOKE ALL ON PROCEDURE a_skd_apply_compose_hook(a_ctx,a_skd_report_map,text,jsonb,jsonb,jsonb,jsonb) FROM PUBLIC, r1_runtime;

CREATE OR REPLACE PROCEDURE a_call_skd_report(
    IN ctx a_ctx,
    INOUT result a_result,
    IN in_json jsonb,
    INOUT out_json jsonb
)
LANGUAGE plpgsql AS
$$
DECLARE
    v_action text;
    v_report_code text;
    v_variant text;
    v_window_id text;
    v_pg_version bigint;
    v_report a_skd_report_map%ROWTYPE;
    v_target_report a_skd_report_map%ROWTYPE;
    v_action_row a_skd_result_action%ROWTYPE;
    v_inst_row a_skd_result_instance%ROWTYPE;
    v_result_id text;
    v_token text;
    v_params jsonb;
    v_incoming_user_settings jsonb;
    v_saved_user_settings jsonb;
    v_active_user_settings jsonb;
    v_user_filters jsonb;
    v_fixed_filters jsonb;
    v_effective_filters jsonb;
    v_exec jsonb;
    v_history jsonb;
    v_calendar_filters jsonb;
    v_filtered jsonb := '[]'::jsonb;
    v_row jsonb;
    v_expires timestamptz;
    v_target_def jsonb;
    v_target_code text;
    v_mapping jsonb;
    v_src_field text;
    v_tgt_field text;
    v_pub_field jsonb;
    v_drill_filters jsonb := '[]'::jsonb;
    v_mapped_filters jsonb := '[]'::jsonb;
    v_schema_ver bigint;
    v_conflict text;
    v_val_err text;
    v_base_variant jsonb;
    v_eff_variant jsonb;
    v_query_sql text;
    v_scan_limit integer;
    v_overflow_msg text;
    v_stream_res jsonb;
    v_hidden_arr text[];
    v_kind_map jsonb;
    v_sanitized_rows jsonb := '[]'::jsonb;
    v_src_params jsonb;
    v_eff_params jsonb;
    v_target_variant_name text;
    v_target_base_variant jsonb;
    v_target_eff_variant jsonb;
    v_drill_field text;
    v_drill_mode text;
    v_include_dev_diag boolean;
    v_source_base jsonb;
    v_balance jsonb;
    v_begin text;
    v_end text;
    v_start timestamp;
    v_finish timestamp;
    v_grain text;
    v_period_key text;
    v_slice_keys jsonb;
    v_windows jsonb := '[]';
    v_show_records boolean;
    v_query_params jsonb;
    v_plan jsonb;
    v_settings_key text;
    v_settings_label text;
    v_generation bigint;
    v_expected_gen bigint;
    v_validate_only boolean;
    v_clear_legacy boolean;
    v_refresh_diags jsonb := '[]'::jsonb;
    v_var_diags jsonb := '[]'::jsonb;
    v_is_wire boolean := false;
    v_is_custom_var boolean := false;
    v_extra_variants jsonb := '[]'::jsonb;
    v_resolved_settings jsonb;
    v_resolved_incoming jsonb;
    v_inc_diags jsonb := '[]'::jsonb;
    v_inc_is_wire boolean := false;
    v_variant_key text;
    v_variant_pres text;
    v_is_shared boolean;
    v_base_var_name text;
    v_can_share boolean;
    v_var_row a_skd_report_variants%ROWTYPE;
    v_entries jsonb;
    v_dot_paths text[];
    v_deref_extra_fields jsonb := '[]'::jsonb;
    v_deref_join_plan jsonb := '[]'::jsonb;
    v_explain_plan jsonb := NULL;
    v_expand_children jsonb := '[]'::jsonb;
    v_param_arity integer;
    v_runtime_fixed_filters jsonb := '[]'::jsonb;
    v_runtime_fixed_params jsonb := '{}'::jsonb;
    v_locked_params jsonb := '[]'::jsonb;
    v_refs text[];
    v_hook_count integer;
    v_hook_out jsonb;
    v_hook_standard boolean := true;
    v_group_keys_arr jsonb := '[]'::jsonb;
    v_safe_active_filters jsonb := '[]'::jsonb;
    v_period_bounds jsonb := NULL;
    v_bal_role text := NULL;
    v_bal_metric text := NULL;
    v_res_logical_id integer := NULL;
    v_filter_elem jsonb;
    v_filter_f text;
    v_func_opts jsonb := '{}'::jsonb;
    v_orig_report a_skd_report_map%ROWTYPE;
    v_fo_res record;
    v_disabled_fields text[] := ARRAY[]::text[];
    v_disabled_params text[] := ARRAY[]::text[];
    v_req_params jsonb := '{}'::jsonb;
    v_fo_diags jsonb := '[]'::jsonb;
    v_p_key text;
    v_p_val jsonb;
    v_p_opt text;
BEGIN
    IF result.failed THEN RETURN; END IF;
    IF ctx.site IS NULL OR ctx.current_user_ref IS NULL THEN
        CALL a_log_error(result.msg, result.failed, 'Authentication and site context are required for SKD reports.');
        RETURN;
    END IF;
    IF in_json IS NULL OR jsonb_typeof(in_json) <> 'object' THEN
        CALL a_log_error(result.msg, result.failed, 'Invalid SKD request payload.');
        RETURN;
    END IF;

    SELECT coalesce(p.pg_version, 1)
      INTO v_pg_version
      FROM a_runtime_publication p
     WHERE p.singleton;
    v_pg_version := coalesce(v_pg_version, 1);

    -- Opportunistic TTL cleanup
    DELETE FROM a_skd_result_instance WHERE expires_at <= clock_timestamp();

    IF (in_json ? 'action') AND jsonb_typeof(in_json->'action') <> 'string' THEN
        CALL a_log_error(result.msg, result.failed, 'Invalid SKD action; expected string.');
        RETURN;
    END IF;
    v_action := in_json->>'action';
    v_refs := a_skd_readable_refs(ctx);
    IF in_json ? 'reportTypeCode' THEN
        SELECT min(m.report_code) INTO v_report_code FROM a_skd_report_map m
         WHERE m.site = ctx.site AND m.enabled AND to_jsonb(m.type_code) = in_json->'reportTypeCode'
           AND m.type_code IS NOT NULL
        HAVING count(*)=1;
        IF NOT FOUND OR (in_json ? 'reportCode' AND in_json->>'reportCode' IS DISTINCT FROM v_report_code) THEN
            CALL a_log_error(result.msg, result.failed, 'Report is unavailable or access denied.');
            RETURN;
        END IF;
        in_json := jsonb_set(in_json, '{reportCode}', to_jsonb(v_report_code));
    END IF;
    IF (v_action IN ('settings_reset','settings_delete','variant_save','variant_delete')
        OR (v_action = 'settings_save' AND (in_json->'validateOnly' IS DISTINCT FROM 'true'::jsonb
            OR coalesce(in_json->'clearLegacyServer','false'::jsonb) <> 'false'::jsonb)))
        AND a_runtime_write_refusal(ctx) IS NOT NULL THEN
        CALL a_log_error(result.msg, result.failed, 'Saving report settings and variants requires write access.');
        RETURN;
    END IF;

    IF (in_json ? 'includeDeveloperDiagnostics') AND jsonb_typeof(in_json->'includeDeveloperDiagnostics') NOT IN ('boolean', 'null') THEN
        CALL a_log_error(result.msg, result.failed, 'Invalid includeDeveloperDiagnostics; expected boolean.');
        RETURN;
    END IF;
    v_include_dev_diag := coalesce((in_json->'includeDeveloperDiagnostics')::boolean, false);
    IF v_include_dev_diag THEN
        SELECT EXISTS (
            SELECT 1 FROM a_auth_user u
             WHERE u.id = ctx.real_user_ref
               AND (coalesce(u.dba, false) OR coalesce(u.dev, false))
        ) AND EXISTS (
            SELECT 1 FROM a_auth_user u
             WHERE u.id = ctx.current_user_ref
               AND (coalesce(u.dba, false) OR coalesce(u.dev, false))
        ) INTO v_include_dev_diag;
    END IF;

    IF (in_json ? 'windowId') AND jsonb_typeof(in_json->'windowId') NOT IN ('string', 'null') THEN
        CALL a_log_error(result.msg, result.failed, 'Invalid windowId; expected string.');
        RETURN;
    END IF;

    -- -----------------------------------------------------------------------
    -- ACTION: execute
    -- -----------------------------------------------------------------------
    IF v_action = 'execute' THEN
        IF (in_json ? 'reportCode') AND jsonb_typeof(in_json->'reportCode') NOT IN ('string', 'null') THEN
            CALL a_log_error(result.msg, result.failed, 'Invalid reportCode; expected string.');
            RETURN;
        END IF;
        IF (in_json ? 'parameters') AND jsonb_typeof(in_json->'parameters') NOT IN ('object', 'null') THEN
            CALL a_log_error(result.msg, result.failed, 'Invalid parameters; expected JSON object.');
            RETURN;
        END IF;
        v_report_code := in_json->>'reportCode';
        v_window_id := coalesce(nullif(btrim(in_json->>'windowId'), ''), 'default');
        IF length(v_window_id) > 128 THEN
            CALL a_log_error(result.msg, result.failed, 'Invalid windowId: maximum length is 128 characters.');
            RETURN;
        END IF;

        IF NOT a_skd_can_read_report(ctx, v_report_code) THEN
            CALL a_log_error(result.msg, result.failed, 'Report is unavailable or access denied.');
            RETURN;
        END IF;

        SELECT * INTO STRICT v_report
          FROM a_skd_report_map m
         WHERE m.site = ctx.site AND m.report_code = v_report_code AND m.enabled;

        -- SKV2-01: Enforce functional_options server-side across settings, parameters, filters, and stream!
        v_func_opts := a_skd_functional_options(ctx);
        v_orig_report := v_report;
        SELECT * INTO v_fo_res
          FROM a_skd_apply_functional_options_to_report(v_orig_report, v_func_opts);
        v_report := v_fo_res.out_report;
        v_disabled_fields := v_fo_res.out_disabled_fields;
        v_disabled_params := v_fo_res.out_disabled_params;

        -- Resolve variant name (built-in OR saved custom/shared variant in a_skd_report_variants)
        SELECT r.out_variant_name, r.out_base_variant, r.out_is_custom, r.out_refresh_diags
          INTO v_variant, v_base_variant, v_is_custom_var, v_var_diags
          FROM a_skd_resolve_effective_base_variant(v_refs, ctx, v_orig_report, in_json->>'variantName') r;
        v_extra_variants := a_skd_list_custom_variants(ctx, v_report.report_code);
        v_settings_key := coalesce(nullif(btrim(in_json->>'settingsKey'), ''), 'default');

        IF (in_json ? 'userSettings') AND jsonb_typeof(in_json->'userSettings') = 'object'
           AND a_skd_is_wire_settings(in_json->'userSettings') THEN
            -- Complete ID-only wire UserSettings snapshot (e.g. from BrowserSkdUserSettingsStorage$)
            SELECT r.out_resolved, r.out_diagnostics, r.out_is_wire
              INTO v_active_user_settings, v_refresh_diags, v_is_wire
              FROM a_skd_resolve_user_settings_wire(v_refs, v_orig_report, v_base_variant, in_json->'userSettings', v_func_opts) r;
        ELSE
            -- SKB-14: Never discard saved user settings on pg_version bump; Refresh handles schema drift.
            SELECT nullif(s.settings, 'null'::jsonb) INTO v_saved_user_settings
              FROM a_skd_user_settings s
             WHERE s.user_ref = ctx.current_user_ref
               AND s.site = ctx.site
               AND s.report_code = v_report.report_code
               AND s.variant_name = v_variant
               AND s.settings_key = v_settings_key;

            IF v_saved_user_settings IS NOT NULL THEN
                SELECT r.out_resolved, r.out_diagnostics, r.out_is_wire
                  INTO v_saved_user_settings, v_refresh_diags, v_is_wire
                  FROM a_skd_resolve_user_settings_wire(v_refs, v_orig_report, v_base_variant, v_saved_user_settings, v_func_opts) r;
            END IF;

            IF (in_json ? 'userSettings') AND jsonb_typeof(in_json->'userSettings') = 'object' THEN
                SELECT r.out_resolved, r.out_diagnostics, r.out_is_wire
                  INTO v_incoming_user_settings, v_inc_diags, v_inc_is_wire
                  FROM a_skd_resolve_user_settings_wire(v_refs, v_orig_report, v_base_variant, in_json->'userSettings', v_func_opts) r;
                v_refresh_diags := v_refresh_diags || v_inc_diags;
                v_active_user_settings := coalesce(v_saved_user_settings, '{}'::jsonb) || v_incoming_user_settings;
                IF jsonb_typeof(v_base_variant->'balanceConfig')='object'
                   AND v_incoming_user_settings ? 'detailMode' AND NOT v_incoming_user_settings ? 'includeDetails' THEN
                    v_active_user_settings := v_active_user_settings - 'includeDetails';
                END IF;
                IF v_saved_user_settings ? 'parameters' AND v_incoming_user_settings ? 'parameters' THEN
                    v_active_user_settings := v_active_user_settings || jsonb_build_object('parameters',
                        (v_saved_user_settings->'parameters') || (v_incoming_user_settings->'parameters'));
                END IF;
            ELSE
                v_active_user_settings := coalesce(v_saved_user_settings, '{}'::jsonb);
            END IF;
        END IF;

        -- Strip disabled parameters from direct incoming request parameters with functional_option_disabled diagnostics
        v_req_params := '{}'::jsonb;
        IF jsonb_typeof(in_json->'parameters') = 'object' THEN
            FOR v_p_key, v_p_val IN SELECT * FROM jsonb_each(in_json->'parameters')
            LOOP
                IF v_p_key = ANY(v_disabled_params) THEN
                    v_p_opt := a_skd_param_disabled_option(v_p_key, v_orig_report.parameters, v_func_opts);
                    v_refresh_diags := v_refresh_diags || jsonb_build_array(jsonb_build_object(
                        'code', 'functional_option_disabled',
                        'severity', 'info',
                        'functionalOption', v_p_opt,
                        'paramName', v_p_key,
                        'message', format('Parameter %s was excluded because functional option %s is disabled.', v_p_key, v_p_opt)
                    ));
                ELSE
                    v_req_params := v_req_params || jsonb_build_object(v_p_key, v_p_val);
                END IF;
            END LOOP;
        END IF;

        -- Sanitize base variant defaults against disabled functional options
        SELECT s.out_variant, s.out_diags
          INTO v_base_variant, v_fo_diags
          FROM a_skd_sanitize_variant_for_functional_options(
              v_base_variant, v_orig_report.public_fields, v_orig_report.parameters, v_func_opts, true
          ) s;

        -- Wave 3: Runtime FixedSettings (passed when opening child report tabs from DrillDown or config hooks)
        IF (in_json ? 'fixedFilters') AND jsonb_typeof(in_json->'fixedFilters') = 'array' THEN
            v_runtime_fixed_filters := in_json->'fixedFilters';
        END IF;
        IF (in_json ? 'fixedParameters') AND jsonb_typeof(in_json->'fixedParameters') = 'object' THEN
            v_runtime_fixed_params := (in_json->'fixedParameters') - v_disabled_params;
            SELECT coalesce(jsonb_agg(k), '[]'::jsonb) INTO v_locked_params
              FROM jsonb_object_keys(v_runtime_fixed_params) k;
        END IF;

        -- Wave 2: Resolve & validate any multi-segment dot-walk paths before merge/filter validation
        SELECT r.out_filters INTO v_fixed_filters
          FROM a_skd_strip_disabled_filters(
              coalesce(v_report.fixed_settings->'filter', '[]'::jsonb),
              v_orig_report.public_fields, v_orig_report.parameters, v_func_opts
          ) r;
        SELECT coalesce(array_agg(DISTINCT x ORDER BY x), ARRAY[]::text[]) INTO v_dot_paths
          FROM unnest(
              a_skd_collect_active_dot_paths(v_active_user_settings, coalesce(v_fixed_filters, '[]'::jsonb) || v_runtime_fixed_filters)
              || a_skd_collect_active_dot_paths(v_base_variant)
          ) x;
        IF cardinality(v_dot_paths) > 0 THEN
            SELECT d.out_extra_public_fields, d.out_error
              INTO v_deref_extra_fields, v_val_err
              FROM a_skd_build_deref_query(v_refs, '', v_report, v_dot_paths) d;
            IF v_val_err IS NOT NULL THEN
                CALL a_log_error(result.msg, result.failed, v_val_err);
                RETURN;
            END IF;
            IF jsonb_array_length(coalesce(v_deref_extra_fields, '[]'::jsonb)) > 0 THEN
                v_report.public_fields := coalesce(v_report.public_fields, '[]'::jsonb) || v_deref_extra_fields;
            END IF;
        END IF;

        v_eff_variant := a_skd_merge_variant_settings(v_report, v_base_variant, v_active_user_settings);
        SELECT s.out_variant INTO v_eff_variant
          FROM a_skd_sanitize_variant_for_functional_options(
              v_eff_variant, v_orig_report.public_fields, v_orig_report.parameters, v_func_opts, true
          ) s;
        IF jsonb_array_length(v_locked_params) > 0 THEN
            v_eff_variant := v_eff_variant || jsonb_build_object('lockedParameters', v_locked_params);
        END IF;
        -- SKV-03 + SKV2-01: Pass v_runtime_fixed_params as authoritative Layer 4; disabled params already stripped!
        v_params := a_skd_parameter_values(v_report, v_eff_variant, v_req_params, v_runtime_fixed_params);
        v_user_filters := coalesce(v_eff_variant->'filter', '[]'::jsonb);
        v_fixed_filters := coalesce(v_fixed_filters, '[]'::jsonb) || v_runtime_fixed_filters;

        -- Validate both runtime fixed filters and user filters strictly on server
        IF jsonb_array_length(v_runtime_fixed_filters) > 0 THEN
            v_val_err := a_skd_validate_filters(v_runtime_fixed_filters, v_report.public_fields);
            IF v_val_err IS NOT NULL THEN
                CALL a_log_error(result.msg, result.failed, v_val_err);
                RETURN;
            END IF;
        END IF;
        v_val_err := a_skd_validate_filters(v_user_filters, v_report.public_fields);
        IF v_val_err IS NOT NULL THEN
            CALL a_log_error(result.msg, result.failed, v_val_err);
            RETURN;
        END IF;

        -- Refuse conflicting fixed vs user filters (never weaken fixed filters!)
        v_conflict := a_skd_check_fixed_filter_conflict(v_fixed_filters, v_user_filters);
        IF v_conflict IS NOT NULL THEN
            CALL a_log_error(result.msg, result.failed, v_conflict);
            RETURN;
        END IF;

        v_effective_filters := a_skd_typed_filters(v_fixed_filters || v_user_filters, v_report.public_fields);

        IF in_json ? 'drillResultId' THEN
            SELECT * INTO v_inst_row FROM a_skd_result_instance
             WHERE result_id = in_json->>'drillResultId' AND window_id = v_window_id
               AND report_code = v_report_code AND user_ref = ctx.current_user_ref AND site = ctx.site
               AND parent_result_id IS NOT NULL AND schema_version = v_pg_version AND expires_at > clock_timestamp();
            IF NOT FOUND OR NOT a_skd_can_read_report(ctx, v_inst_row.drill_context->>'source') THEN
                CALL a_log_error(result.msg, result.failed, 'Drill-down context expired or access denied.');
                RETURN;
            END IF;
            v_effective_filters := v_effective_filters || (v_inst_row.drill_context->'filters');
            v_params := v_params || v_inst_row.effective_params;
            SELECT coalesce(jsonb_agg(DISTINCT k), '[]'::jsonb) INTO v_locked_params
              FROM (
                  SELECT jsonb_array_elements_text(v_locked_params) AS k
                  UNION
                  SELECT jsonb_object_keys(coalesce(v_inst_row.effective_params, '{}'::jsonb)) AS k
              ) q;
            v_eff_variant := v_eff_variant || jsonb_build_object('lockedParameters', v_locked_params);
            IF v_inst_row.drill_context->>'source'=v_report_code AND jsonb_typeof(v_eff_variant->'balanceConfig')='object' THEN
                v_query_params := v_inst_row.drill_context->'queryParams';
                v_eff_variant := v_eff_variant || (v_inst_row.drill_context->'balanceContext');
            END IF;
            IF v_variant = v_inst_row.variant_name AND NOT (in_json ? 'userSettings') THEN
                v_eff_variant := a_skd_merge_variant_settings(v_report,v_eff_variant,
                    (v_inst_row.drill_context->'layout') || jsonb_build_object('groupFilters','[]'::jsonb));
            END IF;
        END IF;

        PERFORM a_skd_check_parameters(v_report,v_eff_variant,v_params);
        v_query_params := coalesce(v_query_params,v_params);
        v_eff_variant := v_eff_variant || jsonb_build_object('parameters',a_skd_typed_parameters(v_report,v_params));

        CALL a_skd_apply_compose_hook(ctx,v_report,v_variant,v_eff_variant,
            v_params,v_query_params,v_effective_filters,v_hook_out,v_hook_count);
        v_hook_standard := v_hook_count IS NULL;

        -- Preserve existing window instances only when explicitly asked (e.g. drill-down re-exec inside child).
        -- On normal top-level re-execute, invalidate only this window's instances (never other windows!).
        IF NOT (in_json ? 'drillResultId') THEN
            DELETE FROM a_skd_result_instance
             WHERE user_ref = ctx.current_user_ref
               AND site = ctx.site
               AND window_id = v_window_id;
        END IF;

        -- Per-user quota cap (max 25 active instances)
        DELETE FROM a_skd_result_instance
         WHERE result_id IN (
             SELECT result_id FROM a_skd_result_instance
              WHERE user_ref = ctx.current_user_ref AND site = ctx.site
              ORDER BY created_at DESC
              OFFSET 24
         );

        -- SKV-02: Never trust client-supplied objectDataSets by default!
        -- DataSetObject rows MUST come from server on_compose_result$ (v_hook_out->'objectDataSets'),
        -- OR ONLY when the report explicitly declares server allowClientObjectDataSets allowlist (validated).
        IF (in_json ? 'objectDataSets') AND jsonb_typeof(in_json->'objectDataSets') IS DISTINCT FROM 'null' THEN
            IF jsonb_typeof(in_json->'objectDataSets') IS DISTINCT FROM 'object' THEN
                CALL a_log_error(result.msg, result.failed, 'Invalid objectDataSets payload; expected object.');
                RETURN;
            END IF;
            IF jsonb_typeof(v_report.default_settings->'allowClientObjectDataSets') IS DISTINCT FROM 'array'
               OR jsonb_array_length(v_report.default_settings->'allowClientObjectDataSets') = 0 THEN
                CALL a_log_error(result.msg, result.failed, 'Client-supplied objectDataSets are not permitted for this report; supply DataSetObject rows via server on_compose_result$.');
                RETURN;
            END IF;
        END IF;

        -- Execute variant's OWN compiled SQL (+ Wave 2 deduplicated LEFT OUTER JOINs under RLS)
        -- OR SKB-13 Multi-Dataset Plan (DataSetUnion / DataSetLinks / DataSetObject under RLS)!
        v_scan_limit := least(greatest(v_report.row_limit * 20, 50000), 1000000);
        IF NOT v_hook_standard THEN
            v_exec := jsonb_build_object('overflow',false,'rows','[]'::jsonb);
        ELSIF jsonb_typeof(v_eff_variant->'dataSets') = 'array' AND jsonb_array_length(v_eff_variant->'dataSets') > 0 THEN
            DECLARE
                v_ds_rows jsonb;
                v_ds_ov boolean;
                v_obj_ds jsonb := '{}'::jsonb;
                v_allow_obj jsonb := coalesce(v_report.default_settings->'allowClientObjectDataSets', '[]'::jsonb);
                v_client_key text;
                v_client_rows jsonb;
                v_client_row jsonb;
                v_row_key text;
                v_pub_names text[];
                v_hidden_names text[];
            BEGIN
                -- Optional explicitly allowlisted client datasets (validated strictly against schema)
                IF jsonb_typeof(in_json->'objectDataSets') = 'object'
                   AND jsonb_typeof(v_allow_obj) = 'array'
                   AND jsonb_array_length(v_allow_obj) > 0 THEN
                    SELECT coalesce(array_agg(coalesce(pf->>'dataPath', pf->>'path', pf->>'field')), ARRAY[]::text[])
                      INTO v_pub_names
                      FROM jsonb_array_elements(coalesce(v_report.public_fields, '[]'::jsonb)) pf;
                    SELECT coalesce(array_agg(x), ARRAY[]::text[])
                      INTO v_hidden_names
                      FROM jsonb_array_elements_text(coalesce(v_report.hidden_fields, '[]'::jsonb) || coalesce(v_eff_variant->'hiddenFields', '[]'::jsonb)) x;
                    FOR v_client_key, v_client_rows IN SELECT key, value FROM jsonb_each(in_json->'objectDataSets') LOOP
                        IF NOT (v_allow_obj ? v_client_key) THEN
                            CALL a_log_error(result.msg, result.failed, format('Client-supplied object dataset %s is not in allowClientObjectDataSets.', v_client_key));
                            RETURN;
                        END IF;
                        IF jsonb_typeof(v_client_rows) <> 'array' THEN
                            CALL a_log_error(result.msg, result.failed, format('Client-supplied object dataset %s must be an array.', v_client_key));
                            RETURN;
                        END IF;
                        FOR v_client_row IN SELECT value FROM jsonb_array_elements(v_client_rows) LOOP
                            IF jsonb_typeof(v_client_row) <> 'object' THEN
                                CALL a_log_error(result.msg, result.failed, format('Client-supplied object dataset %s contains a non-object row.', v_client_key));
                                RETURN;
                            END IF;
                            FOR v_row_key IN SELECT jsonb_object_keys(v_client_row) LOOP
                                IF (v_row_key = ANY(v_hidden_names)) OR (cardinality(v_pub_names) > 0 AND NOT (v_row_key = ANY(v_pub_names))) THEN
                                    CALL a_log_error(result.msg, result.failed, format('Client-supplied object dataset %s contains undeclared or hidden field %s.', v_client_key, v_row_key));
                                    RETURN;
                                END IF;
                            END LOOP;
                        END LOOP;
                        v_obj_ds := v_obj_ds || jsonb_build_object(v_client_key, v_client_rows);
                    END LOOP;
                END IF;
                -- Trusted server hook ALWAYS takes precedence over any allowlisted client data!
                IF jsonb_typeof(v_hook_out->'objectDataSets') = 'object' THEN
                    v_obj_ds := v_obj_ds || (v_hook_out->'objectDataSets');
                END IF;
                SELECT r.out_rows, r.out_overflow, r.out_error
                  INTO v_ds_rows, v_ds_ov, v_val_err
                  FROM a_skd_execute_dataset_plan(
                      v_eff_variant, v_report,
                      a_skd_register_query_parameters(v_eff_variant, v_query_params),
                      v_scan_limit, v_obj_ds
                  ) r;
                IF v_val_err IS NOT NULL THEN
                    CALL a_log_error(result.msg, result.failed, v_val_err);
                    RETURN;
                END IF;
                -- SKV-05: Support dot-walk fields on Multi-Dataset reports via O(N + K) RLS batch enrichment!
                v_dot_paths := a_skd_collect_active_dot_paths(v_eff_variant, v_effective_filters);
                IF NOT coalesce(v_ds_ov, false) AND cardinality(v_dot_paths) > 0 THEN
                    SELECT e.out_rows, e.out_extra_public_fields, e.out_join_plan, e.out_error
                      INTO v_ds_rows, v_deref_extra_fields, v_deref_join_plan, v_val_err
                      FROM a_skd_enrich_rows_with_dot_paths(v_refs, v_ds_rows, v_report, v_dot_paths) e;
                    IF v_val_err IS NOT NULL THEN
                        CALL a_log_error(result.msg, result.failed, v_val_err);
                        RETURN;
                    END IF;
                    IF jsonb_array_length(coalesce(v_deref_extra_fields, '[]'::jsonb)) > 0 THEN
                        v_report.public_fields := coalesce(v_report.public_fields, '[]'::jsonb) || v_deref_extra_fields;
                    END IF;
                END IF;
                v_exec := jsonb_build_object('overflow', v_ds_ov, 'rows', coalesce(v_ds_rows, '[]'::jsonb));
            END;
        ELSE
            v_query_sql := coalesce(nullif(btrim(v_eff_variant->>'compiledSql'), ''), v_report.query_sql);
            v_dot_paths := a_skd_collect_active_dot_paths(v_eff_variant, v_effective_filters);
            IF cardinality(v_dot_paths) > 0 THEN
                SELECT d.out_sql, d.out_extra_public_fields, d.out_join_plan, d.out_error
                  INTO v_query_sql, v_deref_extra_fields, v_deref_join_plan, v_val_err
                  FROM a_skd_build_deref_query(v_refs, v_query_sql, v_report, v_dot_paths) d;
                IF v_val_err IS NOT NULL THEN
                    CALL a_log_error(result.msg, result.failed, v_val_err);
                    RETURN;
                END IF;
                IF jsonb_array_length(coalesce(v_deref_extra_fields, '[]'::jsonb)) > 0 THEN
                    v_report.public_fields := coalesce(v_report.public_fields, '[]'::jsonb) || v_deref_extra_fields;
                END IF;
            END IF;

            v_param_arity := CASE
                WHEN pg_input_is_valid(v_eff_variant->>'paramArity', 'integer') THEN (v_eff_variant->>'paramArity')::integer
                WHEN v_eff_variant->>'queryLanguage' = 'onec' THEN 2
                WHEN v_eff_variant->>'queryLanguage' = 'sql' THEN 1
                ELSE NULL END;
            v_exec := a_execute_rls_skd_query(v_query_sql, current_schema(),
                a_skd_register_query_parameters(v_eff_variant,v_query_params), v_scan_limit, v_param_arity);
            IF v_include_dev_diag AND coalesce((in_json->>'includeExplain')::boolean, false) THEN
                v_explain_plan := a_explain_rls_skd_query(v_query_sql, current_schema(),
                    a_skd_register_query_parameters(v_eff_variant, v_query_params), v_param_arity);
            END IF;
        END IF;
        v_expires := clock_timestamp() + make_interval(secs => v_report.ttl_seconds);
        v_result_id := 'skdr_' || substr(replace(a_skd_new_opaque_token(''), '-', ''), 1, 32);

        IF v_hook_standard AND NOT coalesce((v_exec->>'overflow')::boolean, false) THEN
            -- SKV-07: Expand in_hierarchy / in_list_by_hierarchy filters under RLS before evaluating rows & appearance!
            IF jsonb_typeof(v_eff_variant->'appearance') = 'array' AND jsonb_array_length(v_eff_variant->'appearance') > 0 THEN
                v_eff_variant := jsonb_set(
                    v_eff_variant,
                    '{appearance}',
                    coalesce((
                        SELECT jsonb_agg(
                            CASE WHEN jsonb_typeof(rule->'filter') = 'array'
                                 THEN jsonb_set(rule, '{filter}', a_skd_expand_hierarchy_filters(v_refs, rule->'filter', v_report.public_fields, v_eff_variant, v_query_params))
                                 ELSE rule END
                        ) FROM jsonb_array_elements(v_eff_variant->'appearance') rule
                    ), '[]'::jsonb)
                );
            END IF;
            SELECT filtered, history, calendar_filters INTO v_filtered, v_history, v_calendar_filters
              FROM a_skd_prepare_report_rows(
                  v_exec->'rows', v_report, v_eff_variant,
                  a_skd_expand_hierarchy_filters(v_refs, v_effective_filters, v_report.public_fields, v_eff_variant, v_query_params),
                  v_query_params
              );
        END IF;

        -- Apply overflow check AFTER row-level filters (SKDN-01b: no fake grand total!)
        IF coalesce((v_exec->>'overflow')::boolean, false) OR
           greatest(jsonb_array_length(v_filtered), jsonb_array_length(v_history)) > v_report.row_limit THEN
            v_overflow_msg := format(
                'Result exceeds the report limit of %s rows. Narrow the period or filters and run again.',
                v_report.row_limit
            );
            INSERT INTO a_skd_result_instance (
                result_id, site, user_ref, window_id, report_code, variant_name,
                schema_version, effective_params, effective_filters, effective_settings, row_count, overflow, expires_at
            ) VALUES (
                v_result_id, ctx.site, ctx.current_user_ref, v_window_id, v_report.report_code, v_variant,
                v_pg_version, v_params, v_effective_filters, a_skd_build_effective_settings_dto(v_eff_variant), 0, true, v_expires
            );
            IF in_json ? 'drillResultId' THEN
                UPDATE a_skd_result_instance SET parent_result_id = v_inst_row.parent_result_id,
                    drill_context = v_inst_row.drill_context WHERE result_id = v_result_id;
                DELETE FROM a_skd_result_instance WHERE result_id = v_inst_row.result_id;
            END IF;
            v_plan := a_skd_build_sanitized_plan(v_report, v_variant, v_eff_variant, v_params, v_pg_version, v_extra_variants, a_skd_functional_options(ctx));
            out_json := jsonb_build_object(
                'meta', jsonb_build_object(
                    'resultId', v_result_id,
                    'windowId', v_window_id,
                    'reportCode', v_report.report_code,
                    'reportName', v_report.report_name,
                    'variantName', v_variant,
                    'schemaVersion', v_pg_version,
                    'rowCount', 0,
                    'overflow', true,
                    'overflowMessage', v_overflow_msg,
                    'rowLimit', v_report.row_limit,
                    'effectiveParameters', a_skd_typed_parameters(v_report,v_params),
                    'effectiveFilters', v_effective_filters,
                    'effectiveSettings', a_skd_build_effective_settings_dto(v_eff_variant),
                    'refreshDiagnostics', v_var_diags || v_refresh_diags,
                    'expiresAt', v_expires
                ),
                'plan', v_plan,
                'stream', '[]'::jsonb,
                'rows', '[]'::jsonb
            );
            RETURN;
        END IF;

        INSERT INTO a_skd_result_instance (
            result_id, site, user_ref, window_id, report_code, variant_name,
            schema_version, effective_params, effective_filters, effective_settings, row_count, overflow, expires_at
        ) VALUES (
            v_result_id, ctx.site, ctx.current_user_ref, v_window_id, v_report.report_code, v_variant,
            v_pg_version, v_params, v_effective_filters, a_skd_build_effective_settings_dto(v_eff_variant),
            coalesce(v_hook_count,jsonb_array_length(v_filtered)), false, v_expires
        );

        IF in_json ? 'drillResultId' THEN
            UPDATE a_skd_result_instance SET parent_result_id = v_inst_row.parent_result_id,
                drill_context = v_inst_row.drill_context WHERE result_id = v_result_id;
            DELETE FROM a_skd_result_instance WHERE result_id = v_inst_row.result_id;
        END IF;

        v_stream_res := CASE WHEN v_hook_standard THEN a_skd_build_server_stream(
            v_refs, coalesce(v_history,v_filtered), v_eff_variant || jsonb_build_object('calendarFilters',v_calendar_filters),
            v_report, v_result_id,
            ctx.site, ctx.current_user_ref, v_pg_version, v_expires, v_query_params
        ) ELSE jsonb_build_object('stream',v_hook_out->'stream') END;

        IF v_stream_res->'admittedFilters' <> '[]' THEN
            SELECT coalesce(jsonb_agg(r),'[]') INTO v_filtered FROM jsonb_array_elements(v_filtered) r
             WHERE a_skd_row_matches_filters(r,v_stream_res->'admittedFilters');
            v_effective_filters := v_effective_filters || (v_stream_res->'admittedFilters');
            UPDATE a_skd_result_instance SET row_count=jsonb_array_length(v_filtered) WHERE result_id=v_result_id;
        END IF;
        v_plan := a_skd_build_sanitized_plan(v_report, v_variant, v_eff_variant, v_params, v_pg_version, v_extra_variants, a_skd_functional_options(ctx));

        -- Diagnostic raw rows are returned ONLY when explicitly requested AND never leak hidden fields.
        IF v_include_dev_diag THEN
            SELECT coalesce(array_agg(x), ARRAY[]::text[]) INTO v_hidden_arr
              FROM jsonb_array_elements_text(coalesce(v_report.hidden_fields, '[]'::jsonb) || coalesce(v_eff_variant->'hiddenFields', '[]'::jsonb)) x;
            v_kind_map := a_skd_build_field_kind_map(v_report.public_fields);
            SELECT coalesce(jsonb_agg(a_skd_strip_hidden_values(r, v_hidden_arr, v_kind_map) ORDER BY ord), '[]'::jsonb)
              INTO v_sanitized_rows
              FROM jsonb_array_elements(coalesce(v_filtered, '[]'::jsonb)) WITH ORDINALITY t(r, ord);
        END IF;

        IF v_hook_standard THEN
            v_token := a_skd_mint_action_token(
                v_result_id, ctx.site, ctx.current_user_ref, v_report.report_code, v_pg_version,
                'drill_down', '{}'::jsonb, NULL, NULL, NULL, NULL,
                '[]'::jsonb, v_expires, '[]'::jsonb, NULL
            );
        END IF;

        out_json := jsonb_build_object(
            'meta', jsonb_build_object(
                'resultId', v_result_id,
                'windowId', v_window_id,
                'reportCode', v_report.report_code,
                'reportName', v_report.report_name,
                'variantName', v_variant,
                'schemaVersion', v_pg_version,
                'rowCount', coalesce(v_hook_count,jsonb_array_length(v_filtered)),
                'standardProcessing', v_hook_standard,
                'overflow', false,
                'rowLimit', v_report.row_limit,
                'effectiveParameters', a_skd_typed_parameters(v_report,v_params),
                'effectiveFilters', v_effective_filters,
                'effectiveSettings', a_skd_build_effective_settings_dto(v_eff_variant),
                'refreshDiagnostics', v_var_diags || v_refresh_diags,
                'expiresAt', v_expires
            ) || CASE WHEN v_include_dev_diag THEN jsonb_build_object(
                'derefJoinPlan', v_deref_join_plan,
                'explainPlan', v_explain_plan
            ) ELSE '{}'::jsonb END,
            'plan', v_plan,
            'actionToken', v_token,
            'stream', a_skd_visible_stream(coalesce(v_stream_res->'stream','[]'),v_eff_variant),
            'rows', v_sanitized_rows
        );
        RETURN;

    -- -----------------------------------------------------------------------
    -- ACTION: details_read (SKB-09 — safe server-verified cell context without hidden fields)
    -- -----------------------------------------------------------------------
    ELSIF v_action = 'details_read' THEN
        v_token := in_json->>'actionToken';
        IF v_token IS NULL OR v_token !~ '^skd_[0-9a-f]{64}$' THEN
            CALL a_log_error(result.msg, result.failed, 'Invalid SKD action token.');
            RETURN;
        END IF;

        SELECT a.* INTO v_action_row
          FROM a_skd_result_action a
          JOIN a_skd_result_instance i ON i.result_id = a.result_id
         WHERE a.action_token = v_token
           AND a.site = ctx.site
           AND a.user_ref = ctx.current_user_ref
           AND a.expires_at > clock_timestamp()
           AND i.expires_at > clock_timestamp();
        IF NOT FOUND THEN
            CALL a_log_error(result.msg, result.failed, 'SKD action token is invalid, expired, or belongs to another user.');
            RETURN;
        END IF;

        SELECT * INTO STRICT v_inst_row
          FROM a_skd_result_instance i
         WHERE i.result_id = v_action_row.result_id;

        IF (in_json->>'windowId' IS DISTINCT FROM v_inst_row.window_id)
           OR (in_json ? 'sourceResultId' AND in_json->>'sourceResultId' IS DISTINCT FROM v_inst_row.result_id) THEN
            CALL a_log_error(result.msg, result.failed, 'Action belongs to another report window or result.');
            RETURN;
        END IF;
        IF v_action_row.schema_version <> v_pg_version OR v_inst_row.schema_version <> v_pg_version THEN
            CALL a_log_error(result.msg, result.failed, 'Report schema version changed; please re-run the report.');
            RETURN;
        END IF;
        IF NOT a_skd_can_read_report(ctx, v_action_row.source_report_code) THEN
            CALL a_log_error(result.msg, result.failed, 'Source report access denied.');
            RETURN;
        END IF;

        SELECT * INTO STRICT v_report
          FROM a_skd_report_map m
         WHERE m.site = ctx.site AND m.report_code = v_inst_row.report_code AND m.enabled;
        v_source_base := a_skd_get_base_variant(v_report, v_inst_row.variant_name);
        v_balance := v_source_base->'balanceConfig';
        v_src_params := coalesce(v_inst_row.effective_params, '{}'::jsonb);
        v_slice_keys := coalesce(v_action_row.context_keys, '{}'::jsonb);
        v_windows := coalesce(v_inst_row.effective_settings->'lockedPeriods', '[]'::jsonb);

        SELECT coalesce(array_agg(DISTINCT x), ARRAY[]::text[]) INTO v_hidden_arr
          FROM jsonb_array_elements_text(
              coalesce(v_report.hidden_fields, '[]'::jsonb) || coalesce(v_source_base->'hiddenFields', '[]'::jsonb)
          ) x;
        v_kind_map := a_skd_build_field_kind_map(v_report.public_fields);

        -- Narrow balance period bucket into periodBounds & activeParameters (same logic as drilldown)
        IF jsonb_typeof(v_balance) = 'object' THEN
            FOR v_pub_field IN SELECT f FROM jsonb_array_elements(v_balance->'fields') f
              WHERE f->'role'->>'periodNumber' IS NOT NULL AND v_slice_keys ? (f->>'field')
              ORDER BY (f->'role'->>'periodNumber')::int DESC
            LOOP
                v_period_key := v_pub_field->>'field';
                v_begin := v_balance->>'beginParameter';
                v_end := v_balance->>'endParameter';
                v_grain := coalesce(v_balance->'validationOptions'->'periodGrains'->>v_period_key,
                    v_balance->'calendarAddition'->>'grain', v_balance->>'periodGrain');
                IF v_begin IS NOT NULL AND v_end IS NOT NULL AND v_grain IN
                    ('second','minute','hour','day','week','month','quarter','year','half_year','ten_days') THEN
                    v_start := (v_slice_keys->>v_period_key)::timestamp;
                    SELECT lo, hi INTO v_start, v_finish FROM a_skd_period_bounds(v_start, v_grain);
                    v_windows := v_windows || jsonb_build_array(a_skd_period_condition(
                        v_period_key, v_grain, jsonb_build_array(v_slice_keys->v_period_key)));
                    IF v_src_params ? v_begin AND v_src_params->>v_begin IS NOT NULL THEN
                        v_start := greatest(v_start, (v_src_params->>v_begin)::timestamp);
                    END IF;
                    IF v_src_params ? v_end AND v_src_params->>v_end IS NOT NULL THEN
                        v_finish := least(v_finish - interval '1 microsecond', (v_src_params->>v_end)::timestamp);
                    ELSE
                        v_finish := v_finish - interval '1 microsecond';
                    END IF;
                    v_src_params := v_src_params || jsonb_build_object(v_begin, v_start, v_end, v_finish);
                    v_period_bounds := jsonb_build_object(
                        'beginParameter', v_begin,
                        'endParameter', v_end,
                        'beginValue', to_char(v_start, 'YYYY-MM-DD"T"HH24:MI:SS.US'),
                        'endValue', to_char(v_finish, 'YYYY-MM-DD"T"HH24:MI:SS.US'),
                        'periodField', v_period_key,
                        'periodGrain', v_grain
                    );
                END IF;
            END LOOP;

            IF v_action_row.resource_field IS NOT NULL THEN
                SELECT f->'role'->>'balanceType',
                       coalesce(f->'role'->>'turnoverKind', f->'role'->>'accountingBalanceType', f->'role'->>'balanceType')
                  INTO v_bal_role, v_bal_metric
                  FROM jsonb_array_elements(v_balance->'fields') f
                 WHERE f->>'field' = v_action_row.resource_field
                 LIMIT 1;
                v_bal_role := coalesce(v_bal_role, 'turnover');
                v_bal_metric := coalesce(v_bal_metric, v_bal_role);
            END IF;
        END IF;

        -- Resolve resource logicalId (public only)
        IF v_action_row.resource_field IS NOT NULL THEN
            SELECT CASE WHEN pg_input_is_valid(coalesce(pf->>'logicalId', pf->>'logical_id'), 'integer')
                        THEN coalesce(pf->>'logicalId', pf->>'logical_id')::integer ELSE NULL END
              INTO v_res_logical_id
              FROM jsonb_array_elements(v_report.public_fields) pf
             WHERE (pf->>'dataPath' = v_action_row.resource_field OR pf->>'field' = v_action_row.resource_field)
               AND NOT coalesce((pf->>'isHiddenKey')::boolean, false)
               AND NOT (v_action_row.resource_field = ANY(v_hidden_arr))
             LIMIT 1;
        END IF;

        -- Build public-only groupKeys (NEVER leak hidden fields!)
        v_group_keys_arr := '[]'::jsonb;
        FOR v_src_field IN SELECT jsonb_object_keys(v_slice_keys)
        LOOP
            IF v_src_field = ANY(v_hidden_arr) THEN CONTINUE; END IF;
            SELECT pf INTO v_pub_field
              FROM jsonb_array_elements(v_report.public_fields) pf
             WHERE (pf->>'dataPath' = v_src_field OR pf->>'field' = v_src_field OR pf->>'path' = v_src_field)
               AND NOT coalesce((pf->>'isHiddenKey')::boolean, false)
             LIMIT 1;
            IF v_pub_field IS NULL AND strpos(v_src_field, '.') = 0 THEN CONTINUE; END IF;
            v_group_keys_arr := v_group_keys_arr || jsonb_build_array(jsonb_build_object(
                'field', v_src_field,
                'logicalId', CASE WHEN v_pub_field IS NOT NULL AND pg_input_is_valid(coalesce(v_pub_field->>'logicalId', v_pub_field->>'logical_id'), 'integer')
                                  THEN coalesce(v_pub_field->>'logicalId', v_pub_field->>'logical_id')::integer ELSE NULL END,
                'pathIds', coalesce(v_pub_field->'pathIds', v_pub_field->'path_ids',
                               CASE WHEN v_pub_field IS NOT NULL AND pg_input_is_valid(coalesce(v_pub_field->>'logicalId', v_pub_field->>'logical_id'), 'integer')
                                    THEN jsonb_build_array(coalesce(v_pub_field->>'logicalId', v_pub_field->>'logical_id')::integer)
                                    ELSE '[]'::jsonb END),
                'value', a_skd_json_to_typed_kind(v_slice_keys->v_src_field, coalesce(v_kind_map->>v_src_field, 'string'))
            ));
        END LOOP;

        -- Recursively filter activeFilters to exclude any hidden field reference
        v_safe_active_filters := a_skd_strip_hidden_filters(
            coalesce(v_inst_row.effective_filters, '[]'::jsonb) || v_windows,
            v_hidden_arr
        );

        out_json := jsonb_build_object(
            'sourceReportCode', v_report.report_code,
            'sourceReportName', v_report.report_name,
            'variantName', v_inst_row.variant_name,
            'actionKind', v_action_row.action_kind,
            'resourceField', v_action_row.resource_field,
            'resourceLogicalId', v_res_logical_id,
            'balanceRole', v_bal_role,
            'balanceMetric', v_bal_metric,
            'localTerminal', coalesce(
                (v_inst_row.effective_settings->'lockedKeys') @> v_action_row.context_keys
                AND (v_action_row.resource_field IS NULL OR v_inst_row.effective_settings->>'lockedResource' = v_action_row.resource_field),
                false
            ),
            'referenceGuid', CASE WHEN v_action_row.action_kind = 'open_value' THEN v_action_row.reference_guid ELSE NULL END,
            'groupKeys', v_group_keys_arr,
            'activeFilters', v_safe_active_filters,
            'activeParameters', a_skd_typed_parameters(v_report, v_src_params),
            'periodBounds', v_period_bounds,
            'drillFields', coalesce(v_action_row.drill_fields, '[]'::jsonb)
        );
        RETURN;

    -- -----------------------------------------------------------------------
    -- ACTION: drilldown (same_report or genuine open_value ONLY — SKB-01 removes other_report!)
    -- -----------------------------------------------------------------------
    ELSIF v_action = 'drilldown' THEN
        v_token := in_json->>'actionToken';
        v_target_code := nullif(btrim(coalesce(in_json->>'targetReportCode', '')), '');
        v_drill_field := nullif(btrim(coalesce(in_json->>'drillField', '')), '');
        v_drill_mode := nullif(btrim(coalesce(in_json->>'drillMode', '')), '');

        IF v_token IS NULL OR v_token !~ '^skd_[0-9a-f]{64}$' THEN
            CALL a_log_error(result.msg, result.failed, 'Invalid SKD drill-down action token.');
            RETURN;
        END IF;

        SELECT a.* INTO v_action_row
          FROM a_skd_result_action a
          JOIN a_skd_result_instance i ON i.result_id = a.result_id
         WHERE a.action_token = v_token
           AND a.site = ctx.site
           AND a.user_ref = ctx.current_user_ref
           AND a.expires_at > clock_timestamp()
           AND i.expires_at > clock_timestamp();
        IF NOT FOUND THEN
            CALL a_log_error(result.msg, result.failed, 'SKD action token is invalid, expired, or belongs to another user.');
            RETURN;
        END IF;

        SELECT * INTO STRICT v_inst_row
          FROM a_skd_result_instance i
         WHERE i.result_id = v_action_row.result_id;

        IF (in_json->>'windowId' IS DISTINCT FROM v_inst_row.window_id)
           OR (in_json ? 'sourceResultId' AND in_json->>'sourceResultId' IS DISTINCT FROM v_inst_row.result_id) THEN
            CALL a_log_error(result.msg, result.failed, 'Action belongs to another report window or result.');
            RETURN;
        END IF;
        IF v_action_row.schema_version <> v_pg_version OR v_inst_row.schema_version <> v_pg_version THEN
            CALL a_log_error(result.msg, result.failed, 'Report schema version changed; please re-run the report.');
            RETURN;
        END IF;

        -- Re-check access to source report
        IF NOT a_skd_can_read_report(ctx, v_action_row.source_report_code) THEN
            CALL a_log_error(result.msg, result.failed, 'Source report access denied.');
            RETURN;
        END IF;

        -- Genuine persistent open_value reference (ONLY when drill_field/drill_mode not overridden & ref guid exists)
        IF v_target_code IS NULL AND v_drill_field IS NULL AND v_drill_mode IS NULL
           AND v_action_row.action_kind = 'open_value'
           AND coalesce(v_action_row.reference_guid, '') <> '' THEN
            out_json := jsonb_build_object(
                'kind', 'open_value',
                'referenceGuid', v_action_row.reference_guid,
                'sourceReportCode', v_action_row.source_report_code
            );
            RETURN;
        END IF;

        -- SKB-01: Platform drilldown is strictly same-report! Cross-report navigation lives in configuration hooks.
        IF v_target_code IS NOT NULL AND v_target_code <> v_action_row.source_report_code THEN
            CALL a_log_error(result.msg, result.failed, 'Cross-report drill-down is not handled by the platform; use details_read and configuration on_detail_processing$.');
            RETURN;
        END IF;
        v_target_code := v_action_row.source_report_code;

        SELECT * INTO STRICT v_target_report
          FROM a_skd_report_map m
         WHERE m.site = ctx.site AND m.report_code = v_target_code AND m.enabled;

        -- SKV2-01: Enforce functional_options during drilldown (reject disabled drillField, strip disabled fields/params)
        v_func_opts := a_skd_functional_options(ctx);
        v_orig_report := v_target_report;
        SELECT * INTO v_fo_res
          FROM a_skd_apply_functional_options_to_report(v_orig_report, v_func_opts);
        v_target_report := v_fo_res.out_report;
        v_disabled_fields := v_fo_res.out_disabled_fields;
        v_disabled_params := v_fo_res.out_disabled_params;
        IF v_drill_field IS NOT NULL AND a_skd_field_disabled_option(v_drill_field, v_orig_report.public_fields, v_func_opts) IS NOT NULL THEN
            CALL a_log_error(result.msg, result.failed, format('Drill-down field %s is disabled by functional options.', v_drill_field));
            RETURN;
        END IF;

        -- Preserve server-side effective parameters from source result instance (minus disabled params)
        v_src_params := coalesce(v_inst_row.effective_params, '{}'::jsonb) - v_disabled_params;
        v_report := v_target_report;
        v_source_base := a_skd_get_base_variant(v_report,v_inst_row.variant_name);
        v_balance := v_source_base->'balanceConfig';
        v_slice_keys := coalesce(v_action_row.context_keys, '{}'::jsonb) - v_disabled_fields;
        IF jsonb_typeof(v_balance)='object' THEN
            v_windows := coalesce(v_inst_row.effective_settings->'lockedPeriods','[]');
            IF a_skd_uses_period_history(v_balance) THEN
                v_query_params := coalesce(v_inst_row.drill_context->'queryParams',v_src_params);
            END IF;
            FOR v_pub_field IN SELECT f FROM jsonb_array_elements(v_balance->'fields') f
              WHERE f->'role'->>'periodNumber' IS NOT NULL AND v_slice_keys ? (f->>'field')
              ORDER BY (f->'role'->>'periodNumber')::int DESC
            LOOP
                v_period_key := v_pub_field->>'field';
                v_begin := v_balance->>'beginParameter';
                v_end := v_balance->>'endParameter';
                v_grain := coalesce(v_balance->'validationOptions'->'periodGrains'->>v_period_key,
                    v_balance->'calendarAddition'->>'grain', v_balance->>'periodGrain');
                IF v_begin IS NULL OR v_end IS NULL OR v_grain IS NULL OR v_grain NOT IN
                    ('second','minute','hour','day','week','month','quarter','year','half_year','ten_days') THEN
                    CALL a_log_error(result.msg,result.failed,'Cannot transfer the balance period without its parameters and grain.');
                    RETURN;
                END IF;
                v_start := (v_slice_keys->>v_period_key)::timestamp;
                SELECT lo, hi INTO v_start,v_finish FROM a_skd_period_bounds(v_start,v_grain);
                v_windows := v_windows || jsonb_build_array(a_skd_period_condition(
                    v_period_key,v_grain,jsonb_build_array(v_slice_keys->v_period_key)));
                v_start := greatest(v_start,(v_src_params->>v_begin)::timestamp);
                v_finish := least(v_finish - interval '1 microsecond',(v_src_params->>v_end)::timestamp);
                IF v_start > v_finish THEN
                    CALL a_log_error(result.msg,result.failed,'The selected period is outside the report interval.');
                    RETURN;
                END IF;
                v_src_params := v_src_params || jsonb_build_object(v_begin,v_start,v_end,v_finish);
                v_slice_keys := v_slice_keys - v_period_key;
            END LOOP;
        END IF;
        v_eff_params := v_src_params;

        -- SAME REPORT: keep ALL active source effective_filters (minus disabled FO fields) AND narrow by context_keys
        SELECT r.out_filters INTO v_drill_filters
          FROM a_skd_strip_disabled_filters(
              coalesce(v_inst_row.effective_filters, '[]'::jsonb),
              v_orig_report.public_fields, v_orig_report.parameters, v_func_opts
          ) r;
        FOR v_src_field IN SELECT jsonb_object_keys(v_slice_keys)
        LOOP
            SELECT pf INTO v_pub_field
              FROM jsonb_array_elements(v_target_report.public_fields) AS pf
             WHERE pf->>'dataPath' = v_src_field OR pf->>'field' = v_src_field OR pf->>'path' = v_src_field
             LIMIT 1;
            IF v_pub_field IS NOT NULL THEN
                v_drill_filters := v_drill_filters || jsonb_build_array(
                    jsonb_build_object(
                        'field', v_src_field,
                        'op', CASE WHEN v_slice_keys->>v_src_field IS NULL THEN 'is_null' ELSE 'eq' END,
                        'value', v_slice_keys->v_src_field
                    )
                );
            END IF;
        END LOOP;

        -- Combine with fixed filters via AND (never weaken!)
        SELECT r.out_filters INTO v_fixed_filters
          FROM a_skd_strip_disabled_filters(
              coalesce(v_target_report.fixed_settings->'filter', '[]'::jsonb),
              v_orig_report.public_fields, v_orig_report.parameters, v_func_opts
          ) r;
        v_effective_filters := a_skd_typed_filters(coalesce(v_fixed_filters, '[]'::jsonb), v_target_report.public_fields) || v_drill_filters;

        -- Resolve target variant config (built-in OR custom saved variant)
        SELECT r.out_variant_name, r.out_base_variant, r.out_is_custom, r.out_refresh_diags
          INTO v_target_variant_name, v_target_base_variant, v_is_custom_var, v_var_diags
          FROM a_skd_resolve_effective_base_variant(v_refs, ctx, v_orig_report, v_inst_row.variant_name) r;
        SELECT s.out_variant INTO v_target_base_variant
          FROM a_skd_sanitize_variant_for_functional_options(
              v_target_base_variant, v_orig_report.public_fields, v_orig_report.parameters, v_func_opts, true
          ) s;
        v_target_eff_variant := a_skd_merge_variant_settings(v_target_report,v_target_base_variant,'{}');
        SELECT s.out_variant INTO v_target_eff_variant
          FROM a_skd_sanitize_variant_for_functional_options(
              v_target_eff_variant, v_orig_report.public_fields, v_orig_report.parameters, v_func_opts, true
          ) s;
        v_params := a_skd_parameter_values(v_target_report,v_target_eff_variant,'{}'::jsonb,v_eff_params);
        PERFORM a_skd_check_parameters(v_target_report,v_target_eff_variant,v_params);
        v_eff_params := v_params;
        SELECT coalesce(jsonb_agg(k), '[]'::jsonb) INTO v_locked_params
          FROM jsonb_object_keys(coalesce(v_eff_params, '{}'::jsonb)) k;
        v_target_eff_variant := v_target_eff_variant || jsonb_build_object('lockedParameters', v_locked_params);

        -- Same-report drill-down adjusts grouping/detailMode cleanly (e.g. A -> X/Y, or A/X -> ops 1 & 2!)
        IF v_target_eff_variant ? 'balanceConfig' AND jsonb_typeof(v_target_eff_variant->'balanceConfig') = 'object' THEN
            IF v_drill_field IS NOT NULL AND NOT EXISTS (
                SELECT FROM jsonb_array_elements(v_balance->'fields') f WHERE f->>'field'=v_drill_field
                   AND ((f->'role'->>'dimension')::boolean OR f->'role'->>'periodNumber' IS NOT NULL)) THEN
                CALL a_log_error(result.msg,result.failed,'Invalid balance drill-down field.');
                RETURN;
            END IF;
            SELECT coalesce(f->'role'->>'balanceType','turnover') INTO v_period_key
              FROM jsonb_array_elements(v_balance->'fields') f WHERE f->>'field'=v_action_row.resource_field;
            v_show_records := v_drill_field IS NULL AND (v_action_row.context_keys <> '{}'::jsonb OR v_windows<>'[]');
            v_target_eff_variant := v_target_eff_variant || jsonb_build_object(
                'balanceRole', v_period_key, 'pivot',NULL,
                'keyEnd',v_inst_row.effective_settings->'keyEnd',
                'lockedPeriods',v_windows, 'lockedKeys',v_action_row.context_keys,
                'lockedResource',v_action_row.resource_field,
                'groupFields', CASE WHEN v_drill_field IS NOT NULL THEN jsonb_build_array(v_drill_field)
                     WHEN v_windows<>'[]' THEN v_target_eff_variant->'groupFields'
                     WHEN jsonb_array_length(v_action_row.drill_fields)>0 THEN v_action_row.drill_fields
                     ELSE v_target_eff_variant->'groupFields' END,
                'detailMode', CASE WHEN v_show_records THEN 'records' ELSE 'aggregated' END,
                'includeDetails', v_show_records);
        ELSIF v_drill_field IS NOT NULL THEN
            IF strpos(v_drill_field, '.') > 0 THEN
                SELECT d.out_extra_public_fields, d.out_error
                  INTO v_deref_extra_fields, v_val_err
                  FROM a_skd_build_deref_query(v_refs, '', v_target_report, ARRAY[v_drill_field]) d;
                IF v_val_err IS NOT NULL THEN
                    CALL a_log_error(result.msg, result.failed, v_val_err);
                    RETURN;
                END IF;
                IF jsonb_array_length(coalesce(v_deref_extra_fields, '[]'::jsonb)) > 0 THEN
                    v_target_report.public_fields := coalesce(v_target_report.public_fields, '[]'::jsonb) || v_deref_extra_fields;
                END IF;
            END IF;
            SELECT pf INTO v_pub_field
              FROM jsonb_array_elements(v_target_report.public_fields) AS pf
             WHERE pf->>'dataPath' = v_drill_field OR pf->>'field' = v_drill_field OR pf->>'path' = v_drill_field
             LIMIT 1;
            IF v_pub_field IS NULL THEN
                CALL a_log_error(result.msg, result.failed, format('Invalid drill-down field: %s', v_drill_field));
                RETURN;
            END IF;
            v_target_eff_variant := v_target_eff_variant || jsonb_build_object(
                'groupFields', jsonb_build_array(v_drill_field),
                'pivot', 'null'::jsonb,
                'detailMode', 'aggregated',
                'includeDetails', false
            );
        ELSIF v_drill_mode IS DISTINCT FROM 'details'
              AND jsonb_typeof(v_action_row.drill_fields) = 'array'
              AND jsonb_array_length(v_action_row.drill_fields) > 0 THEN
            v_target_eff_variant := v_target_eff_variant || jsonb_build_object(
                'groupFields', jsonb_build_array(v_action_row.drill_fields->>0),
                'pivot', 'null'::jsonb,
                'detailMode', 'aggregated',
                'includeDetails', false
            );
        ELSE
            -- Default: show exact matching records
            v_target_eff_variant := v_target_eff_variant || jsonb_build_object(
                'groupFields', '[]'::jsonb,
                'pivot', 'null'::jsonb,
                'detailMode', 'records',
                'includeDetails', true
            );
        END IF;

        -- Parent membership is already locked in v_drill_filters. Do not
        -- reapply its group predicate to the new detail layout.
        v_target_eff_variant := v_target_eff_variant || jsonb_build_object('groupFilters','[]'::jsonb);
        v_query_params := coalesce(v_query_params,v_eff_params);
        CALL a_skd_apply_compose_hook(ctx,v_target_report,v_target_variant_name,v_target_eff_variant,
            v_eff_params,v_query_params,v_effective_filters,v_hook_out,v_hook_count);
        v_hook_standard := v_hook_count IS NULL;
        -- Execute LIVE query under current RLS (+ Wave 2 deduplicated LEFT OUTER JOINs for dot-walk paths!)
        -- SKV-05: Support Multi-Dataset plans (DataSetUnion / DataSetLinks / DataSetObject) + dot-walk during drilldown!
        v_scan_limit := least(greatest(v_target_report.row_limit * 20, 50000), 1000000);
        v_dot_paths := a_skd_collect_active_dot_paths(v_target_eff_variant, v_effective_filters, v_drill_field);
        IF NOT v_hook_standard THEN
            v_exec := jsonb_build_object('overflow',false,'rows','[]'::jsonb);
        ELSIF jsonb_typeof(v_target_eff_variant->'dataSets') = 'array' AND jsonb_array_length(v_target_eff_variant->'dataSets') > 0 THEN
            DECLARE
                v_ds_rows jsonb;
                v_ds_ov boolean;
                v_obj_ds jsonb := '{}'::jsonb;
            BEGIN
                v_obj_ds := coalesce(v_hook_out->'objectDataSets','{}'::jsonb);
                SELECT r.out_rows, r.out_overflow, r.out_error
                  INTO v_ds_rows, v_ds_ov, v_val_err
                  FROM a_skd_execute_dataset_plan(
                      v_target_eff_variant, v_target_report,
                      a_skd_register_query_parameters(v_target_eff_variant, v_query_params),
                      v_scan_limit, v_obj_ds
                  ) r;
                IF v_val_err IS NOT NULL THEN
                    CALL a_log_error(result.msg, result.failed, v_val_err);
                    RETURN;
                END IF;
                IF NOT coalesce(v_ds_ov, false) AND cardinality(v_dot_paths) > 0 THEN
                    SELECT e.out_rows, e.out_extra_public_fields, e.out_join_plan, e.out_error
                      INTO v_ds_rows, v_deref_extra_fields, v_deref_join_plan, v_val_err
                      FROM a_skd_enrich_rows_with_dot_paths(v_refs, v_ds_rows, v_target_report, v_dot_paths) e;
                    IF v_val_err IS NOT NULL THEN
                        CALL a_log_error(result.msg, result.failed, v_val_err);
                        RETURN;
                    END IF;
                    IF jsonb_array_length(coalesce(v_deref_extra_fields, '[]'::jsonb)) > 0 THEN
                        v_target_report.public_fields := coalesce(v_target_report.public_fields, '[]'::jsonb) || v_deref_extra_fields;
                    END IF;
                END IF;
                v_exec := jsonb_build_object('overflow', v_ds_ov, 'rows', coalesce(v_ds_rows, '[]'::jsonb));
            END;
        ELSE
            v_query_sql := coalesce(nullif(btrim(v_target_eff_variant->>'compiledSql'), ''), v_target_report.query_sql);
            IF cardinality(v_dot_paths) > 0 THEN
                SELECT d.out_sql, d.out_extra_public_fields, d.out_join_plan, d.out_error
                  INTO v_query_sql, v_deref_extra_fields, v_deref_join_plan, v_val_err
                  FROM a_skd_build_deref_query(v_refs, v_query_sql, v_target_report, v_dot_paths) d;
                IF v_val_err IS NOT NULL THEN
                    CALL a_log_error(result.msg, result.failed, v_val_err);
                    RETURN;
                END IF;
                IF jsonb_array_length(coalesce(v_deref_extra_fields, '[]'::jsonb)) > 0 THEN
                    v_target_report.public_fields := coalesce(v_target_report.public_fields, '[]'::jsonb) || v_deref_extra_fields;
                END IF;
            END IF;
            v_exec := a_execute_rls_skd_query(v_query_sql, current_schema(),
                a_skd_register_query_parameters(v_target_eff_variant,v_query_params), v_scan_limit,
                CASE WHEN pg_input_is_valid(v_target_eff_variant->>'paramArity', 'integer') THEN (v_target_eff_variant->>'paramArity')::integer
                     WHEN v_target_eff_variant->>'queryLanguage' = 'onec' THEN 2
                     WHEN v_target_eff_variant->>'queryLanguage' = 'sql' THEN 1
                     ELSE NULL END);
        END IF;

        IF v_hook_standard AND NOT coalesce((v_exec->>'overflow')::boolean, false) THEN
            IF jsonb_typeof(v_target_eff_variant->'appearance') = 'array' AND jsonb_array_length(v_target_eff_variant->'appearance') > 0 THEN
                v_target_eff_variant := jsonb_set(
                    v_target_eff_variant,
                    '{appearance}',
                    coalesce((
                        SELECT jsonb_agg(
                            CASE WHEN jsonb_typeof(rule->'filter') = 'array'
                                 THEN jsonb_set(rule, '{filter}', a_skd_expand_hierarchy_filters(v_refs, rule->'filter', v_target_report.public_fields, v_target_eff_variant, v_query_params))
                                 ELSE rule END
                        ) FROM jsonb_array_elements(v_target_eff_variant->'appearance') rule
                    ), '[]'::jsonb)
                );
            END IF;
            SELECT filtered, history, calendar_filters INTO v_filtered, v_history, v_calendar_filters
              FROM a_skd_prepare_report_rows(
                  v_exec->'rows', v_target_report, v_target_eff_variant,
                  a_skd_expand_hierarchy_filters(v_refs, v_effective_filters, v_target_report.public_fields, v_target_eff_variant, v_query_params),
                  v_query_params
              );
        END IF;

        IF coalesce((v_exec->>'overflow')::boolean, false) OR
           greatest(jsonb_array_length(v_filtered), jsonb_array_length(v_history)) > v_target_report.row_limit THEN
            v_overflow_msg := format(
                'Drill-down result exceeds the report limit of %s rows. Narrow the source filter or period.',
                v_target_report.row_limit
            );
            out_json := jsonb_build_object(
                'kind', 'same_report',
                'targetReportCode', v_target_code,
                'targetReportName', v_target_report.report_name,
                'variantName', v_target_variant_name,
                'overflow', true,
                'overflowMessage', v_overflow_msg,
                'stream', '[]'::jsonb,
                'rows', '[]'::jsonb
            );
            RETURN;
        END IF;

        -- DO NOT delete parent a_skd_result_instance! Store child under its own childWindowId when opening a new tab.
        IF (in_json ? 'childWindowId') AND length(coalesce(in_json->>'childWindowId', '')) > 128 THEN
            CALL a_log_error(result.msg, result.failed, 'Invalid childWindowId (max length 128).');
            RETURN;
        END IF;
        v_expires := clock_timestamp() + make_interval(secs => v_target_report.ttl_seconds);
        v_result_id := 'skdr_' || substr(replace(a_skd_new_opaque_token(''), '-', ''), 1, 32);
        INSERT INTO a_skd_result_instance (
            result_id, site, user_ref, window_id, report_code, variant_name,
            schema_version, effective_params, effective_filters, effective_settings,
            drill_context, parent_result_id, row_count, overflow, expires_at
        ) VALUES (
            v_result_id, ctx.site, ctx.current_user_ref,
            coalesce(nullif(btrim(in_json->>'childWindowId'), ''), nullif(btrim(in_json->>'windowId'), ''), v_inst_row.window_id),
            v_target_report.report_code, v_target_variant_name,
            v_pg_version, v_eff_params, v_effective_filters,
            a_skd_build_effective_settings_dto(v_target_eff_variant),
            jsonb_build_object('source',v_action_row.source_report_code, 'filters', v_drill_filters,
               'queryParams',v_query_params,
               'balanceContext',jsonb_build_object(
                    'balanceRole',v_target_eff_variant->'balanceRole',
                    'keyEnd',v_target_eff_variant->'keyEnd',
                    'lockedPeriods',v_windows,'lockedKeys',v_target_eff_variant->'lockedKeys',
                    'lockedResource',v_target_eff_variant->'lockedResource'),
               'layout',jsonb_build_object('groupFields', v_target_eff_variant->'groupFields',
                   'includeDetails', v_target_eff_variant->'includeDetails', 'detailMode', v_target_eff_variant->'detailMode',
                   'pivot',v_target_eff_variant->'pivot')), v_inst_row.result_id,
            coalesce(v_hook_count,jsonb_array_length(v_filtered)), false, v_expires
        );

        v_stream_res := CASE WHEN v_hook_standard THEN a_skd_build_server_stream(
            v_refs, coalesce(v_history,v_filtered), v_target_eff_variant || jsonb_build_object('calendarFilters',v_calendar_filters),
            v_target_report, v_result_id,
            ctx.site, ctx.current_user_ref, v_pg_version, v_expires, v_query_params
        ) ELSE jsonb_build_object('stream',v_hook_out->'stream') END;

        IF v_stream_res->'admittedFilters' <> '[]' THEN
            SELECT coalesce(jsonb_agg(r),'[]') INTO v_filtered FROM jsonb_array_elements(v_filtered) r
             WHERE a_skd_row_matches_filters(r,v_stream_res->'admittedFilters');
            v_effective_filters := v_effective_filters || (v_stream_res->'admittedFilters');
            UPDATE a_skd_result_instance SET row_count=jsonb_array_length(v_filtered) WHERE result_id=v_result_id;
        END IF;
        v_plan := a_skd_build_sanitized_plan(
            v_target_report, v_target_variant_name, v_target_eff_variant, v_eff_params, v_pg_version,
            a_skd_list_custom_variants(ctx, v_target_report.report_code),
            a_skd_functional_options(ctx)
        );

        IF v_include_dev_diag THEN
            SELECT coalesce(array_agg(x), ARRAY[]::text[]) INTO v_hidden_arr
              FROM jsonb_array_elements_text(coalesce(v_target_report.hidden_fields, '[]'::jsonb) || coalesce(v_target_eff_variant->'hiddenFields', '[]'::jsonb)) x;
            v_kind_map := a_skd_build_field_kind_map(v_target_report.public_fields);
            SELECT coalesce(jsonb_agg(a_skd_strip_hidden_values(r, v_hidden_arr, v_kind_map) ORDER BY ord), '[]'::jsonb)
              INTO v_sanitized_rows
              FROM jsonb_array_elements(coalesce(v_filtered, '[]'::jsonb)) WITH ORDINALITY t(r, ord);
        END IF;

        out_json := jsonb_build_object(
            'kind', 'same_report',
            'targetReportCode', v_target_code,
            'targetReportName', v_target_report.report_name,
            'variantName', v_target_variant_name,
            'resultId', v_result_id,
            'parentResultId', v_inst_row.result_id,
            'appliedFilters', v_effective_filters,
            'appliedParameters', a_skd_typed_parameters(v_target_report,v_eff_params),
            'overflow', false,
            'rowCount', coalesce(v_hook_count,jsonb_array_length(v_filtered)),
            'standardProcessing', v_hook_standard,
            'plan', v_plan,
            'stream', a_skd_visible_stream(coalesce(v_stream_res->'stream','[]'),v_target_eff_variant),
            'rows', v_sanitized_rows
        );
        RETURN;

    -- -----------------------------------------------------------------------
    -- ACTION: close_result / close_window
    -- -----------------------------------------------------------------------
    ELSIF v_action = 'close_result' THEN
        v_result_id := in_json->>'resultId';
        IF coalesce(v_result_id, '') = '' THEN
            CALL a_log_error(result.msg, result.failed, 'Missing resultId for close_result.');
            RETURN;
        END IF;
        DELETE FROM a_skd_result_instance
         WHERE result_id = v_result_id
           AND site = ctx.site
           AND user_ref = ctx.current_user_ref;
        out_json := jsonb_build_object('closed', true, 'resultId', v_result_id);
        RETURN;

    ELSIF v_action = 'close_window' THEN
        v_window_id := nullif(btrim(coalesce(in_json->>'windowId', '')), '');
        IF v_window_id IS NULL OR length(v_window_id) > 128 THEN
            CALL a_log_error(result.msg, result.failed, 'Invalid windowId for close_window.');
            RETURN;
        END IF;
        DELETE FROM a_skd_result_instance
         WHERE window_id = v_window_id
           AND site = ctx.site
           AND user_ref = ctx.current_user_ref;
        out_json := jsonb_build_object('closed', true, 'windowId', v_window_id);
        RETURN;

    -- -----------------------------------------------------------------------
    -- ACTION: settings_read (SKB-14: Refresh instead of pg_version wipe!)
    -- -----------------------------------------------------------------------
    ELSIF v_action = 'settings_read' THEN
        v_report_code := in_json->>'reportCode';
        IF NOT a_skd_can_read_report(ctx, v_report_code) THEN
            CALL a_log_error(result.msg, result.failed, 'Report access denied.');
            RETURN;
        END IF;
        SELECT * INTO STRICT v_report
          FROM a_skd_report_map m
         WHERE m.site = ctx.site AND m.report_code = v_report_code AND m.enabled;

        -- SKV2-01: Compute functional_options snapshot once for settings_read (Refresh diagnostics + filtered catalog/plan)
        v_func_opts := a_skd_functional_options(ctx);
        v_orig_report := v_report;
        SELECT * INTO v_fo_res
          FROM a_skd_apply_functional_options_to_report(v_orig_report, v_func_opts);
        v_report := v_fo_res.out_report;
        v_disabled_fields := v_fo_res.out_disabled_fields;
        v_disabled_params := v_fo_res.out_disabled_params;

        SELECT r.out_variant_name, r.out_base_variant, r.out_is_custom, r.out_refresh_diags
          INTO v_variant, v_base_variant, v_is_custom_var, v_var_diags
          FROM a_skd_resolve_effective_base_variant(v_refs, ctx, v_orig_report, in_json->>'variantName') r;
        v_extra_variants := a_skd_list_custom_variants(ctx, v_report.report_code);
        v_settings_key := coalesce(nullif(btrim(in_json->>'settingsKey'), ''), 'default');

        SELECT s.settings, s.schema_version, s.generation, s.label
          INTO v_saved_user_settings, v_schema_ver, v_generation, v_settings_label
          FROM a_skd_user_settings s
         WHERE s.user_ref = ctx.current_user_ref
           AND s.site = ctx.site
           AND s.report_code = v_report_code
           AND s.variant_name = v_variant
           AND s.settings_key = v_settings_key;

        IF NOT FOUND OR v_saved_user_settings = 'null'::jsonb THEN
            -- SKV-06 + SKV2-01: Resolve browser-stored dot-walk pathIds & check functional_options
            v_dot_paths := a_skd_collect_active_dot_paths(v_base_variant);
            IF (in_json ? 'wireSettings') AND jsonb_typeof(in_json->'wireSettings') = 'object' THEN
                BEGIN
                    SELECT r.out_resolved, r.out_diagnostics
                      INTO v_resolved_incoming, v_inc_diags
                      FROM a_skd_resolve_user_settings_wire(v_refs, v_orig_report, v_base_variant, in_json->'wireSettings', v_func_opts) r;
                    v_var_diags := v_var_diags || coalesce(v_inc_diags, '[]'::jsonb);
                    SELECT coalesce(array_agg(DISTINCT x ORDER BY x), ARRAY[]::text[]) INTO v_dot_paths
                      FROM unnest(v_dot_paths || a_skd_collect_active_dot_paths(v_resolved_incoming)) x;
                EXCEPTION WHEN SQLSTATE 'P2001' THEN
                    v_var_diags := v_var_diags || jsonb_build_array(jsonb_build_object(
                        'code', 'restricted_field',
                        'severity', 'warning',
                        'message', SQLERRM
                    ));
                END;
            END IF;
            SELECT s.out_variant INTO v_base_variant
              FROM a_skd_sanitize_variant_for_functional_options(
                  v_base_variant, v_orig_report.public_fields, v_orig_report.parameters, v_func_opts, true
              ) s;
            IF cardinality(v_dot_paths) > 0 THEN
                SELECT d.out_extra_public_fields INTO v_deref_extra_fields
                  FROM a_skd_build_deref_query(v_refs, '', v_report, v_dot_paths) d;
                IF jsonb_array_length(coalesce(v_deref_extra_fields, '[]'::jsonb)) > 0 THEN
                    v_report.public_fields := coalesce(v_report.public_fields, '[]'::jsonb) || v_deref_extra_fields;
                END IF;
            END IF;
            v_eff_variant := a_skd_merge_variant_settings(v_report, v_base_variant, '{}');
            out_json := jsonb_build_object(
                'variantName', v_variant,
                'settingsKey', v_settings_key,
                'label', '',
                'generation', coalesce(v_generation, 0),
                'settings', NULL,
                'wireSettings', NULL,
                'effectiveSettings', a_skd_build_effective_settings_dto(v_eff_variant),
                'userSettings', a_skd_extract_user_settings_catalog(v_report, v_eff_variant),
                'schemaVersion', v_pg_version,
                'stale', false,
                'refreshed', (jsonb_array_length(v_var_diags) > 0),
                'refreshDiagnostics', v_var_diags
            );
        ELSE
            SELECT r.out_resolved, r.out_diagnostics, r.out_is_wire
              INTO v_resolved_settings, v_refresh_diags, v_is_wire
              FROM a_skd_resolve_user_settings_wire(v_refs, v_orig_report, v_base_variant, v_saved_user_settings, v_func_opts) r;
            v_dot_paths := a_skd_collect_active_dot_paths(v_resolved_settings) || a_skd_collect_active_dot_paths(v_base_variant);
            IF (in_json ? 'wireSettings') AND jsonb_typeof(in_json->'wireSettings') = 'object' THEN
                BEGIN
                    SELECT r.out_resolved, r.out_diagnostics
                      INTO v_resolved_incoming, v_inc_diags
                      FROM a_skd_resolve_user_settings_wire(v_refs, v_orig_report, v_base_variant, in_json->'wireSettings', v_func_opts) r;
                    v_refresh_diags := v_refresh_diags || coalesce(v_inc_diags, '[]'::jsonb);
                    v_dot_paths := v_dot_paths || a_skd_collect_active_dot_paths(v_resolved_incoming);
                EXCEPTION WHEN SQLSTATE 'P2001' THEN
                    v_refresh_diags := v_refresh_diags || jsonb_build_array(jsonb_build_object(
                        'code', 'restricted_field',
                        'severity', 'warning',
                        'message', SQLERRM
                    ));
                END;
            END IF;
            SELECT s.out_variant INTO v_base_variant
              FROM a_skd_sanitize_variant_for_functional_options(
                  v_base_variant, v_orig_report.public_fields, v_orig_report.parameters, v_func_opts, true
              ) s;
            SELECT coalesce(array_agg(DISTINCT x ORDER BY x), ARRAY[]::text[]) INTO v_dot_paths
              FROM unnest(v_dot_paths) x;
            IF cardinality(v_dot_paths) > 0 THEN
                SELECT d.out_extra_public_fields INTO v_deref_extra_fields
                  FROM a_skd_build_deref_query(v_refs, '', v_report, v_dot_paths) d;
                IF jsonb_array_length(coalesce(v_deref_extra_fields, '[]'::jsonb)) > 0 THEN
                    v_report.public_fields := coalesce(v_report.public_fields, '[]'::jsonb) || v_deref_extra_fields;
                END IF;
            END IF;
            BEGIN
                v_eff_variant := a_skd_merge_variant_settings(v_report, v_base_variant, v_resolved_settings);
                PERFORM a_skd_check_parameters(v_report,v_eff_variant,a_skd_parameter_values(v_report,v_eff_variant,'{}'));
            EXCEPTION WHEN SQLSTATE 'P2001' THEN
                v_val_err := SQLERRM;
                v_eff_variant := a_skd_merge_variant_settings(v_report, v_base_variant, '{}');
            END;
            out_json := jsonb_build_object(
                'variantName', v_variant,
                'settingsKey', v_settings_key,
                'label', coalesce(v_settings_label, ''),
                'generation', coalesce(v_generation, 1),
                'settings', v_resolved_settings,
                'wireSettings', CASE WHEN v_is_wire THEN v_saved_user_settings ELSE NULL END,
                'effectiveSettings', a_skd_build_effective_settings_dto(v_eff_variant),
                'userSettings', a_skd_extract_user_settings_catalog(v_report, v_eff_variant),
                'schemaVersion', v_pg_version,
                'stale', false,
                'refreshed', (jsonb_array_length(v_var_diags || v_refresh_diags) > 0),
                'refreshDiagnostics', v_var_diags || v_refresh_diags
            );
        END IF;
        out_json := out_json || jsonb_build_object(
            'validationError',v_val_err,'resourceCatalog',v_eff_variant->'resourceCatalog',
            'plan',a_skd_build_sanitized_plan(v_report,v_variant,v_eff_variant,'{}',v_pg_version,v_extra_variants,v_func_opts));
        RETURN;

    -- -----------------------------------------------------------------------
    -- Save, reset and delete share a version check, including first use of a settings key.
    -- -----------------------------------------------------------------------
    ELSIF v_action IN ('settings_save', 'settings_reset', 'settings_delete') THEN
        v_report_code := in_json->>'reportCode';
        v_active_user_settings := in_json->'settings';
        IF NOT a_skd_can_read_report(ctx, v_report_code) THEN
            CALL a_log_error(result.msg, result.failed, 'Report access denied.');
            RETURN;
        END IF;
        IF v_action = 'settings_save' AND jsonb_typeof(v_active_user_settings) IS DISTINCT FROM 'object' THEN
            CALL a_log_error(result.msg, result.failed, 'Invalid SKD user settings object.');
            RETURN;
        END IF;
        -- SKM-13: keep type validation when schemaVersion is supplied, but do NOT reject on pg_version drift (SKB-14).
        IF (in_json ? 'schemaVersion') AND jsonb_typeof(in_json->'schemaVersion') <> 'null' THEN
            IF jsonb_typeof(in_json->'schemaVersion') NOT IN ('number', 'string')
               OR NOT pg_input_is_valid(in_json->>'schemaVersion', 'bigint') THEN
                CALL a_log_error(result.msg, result.failed, 'Invalid schemaVersion; expected integer.');
                RETURN;
            END IF;
        END IF;
        IF (in_json ? 'expectedGeneration') AND jsonb_typeof(in_json->'expectedGeneration') <> 'null' THEN
            IF jsonb_typeof(in_json->'expectedGeneration') NOT IN ('number', 'string')
               OR NOT pg_input_is_valid(in_json->>'expectedGeneration', 'bigint') THEN
                CALL a_log_error(result.msg, result.failed, 'Invalid expectedGeneration; expected integer.');
                RETURN;
            END IF;
            v_expected_gen := (in_json->>'expectedGeneration')::bigint;
        END IF;
        v_settings_key := coalesce(nullif(btrim(in_json->>'settingsKey'), ''), 'default');
        IF length(v_settings_key) > 128 THEN
            CALL a_log_error(result.msg, result.failed, 'Invalid settingsKey: maximum length is 128 characters.');
            RETURN;
        END IF;
        v_settings_label := left(coalesce(in_json->>'label', ''), 256);
        v_validate_only := v_action = 'settings_save' AND coalesce((in_json->>'validateOnly')::boolean, false);
        v_clear_legacy := coalesce((in_json->>'clearLegacyServer')::boolean, false);

        SELECT * INTO STRICT v_report
          FROM a_skd_report_map m
         WHERE m.site = ctx.site AND m.report_code = v_report_code AND m.enabled;

        -- SKV2-01: Enforce functional_options fail-closed on settings_save!
        v_func_opts := a_skd_functional_options(ctx);
        v_orig_report := v_report;
        SELECT * INTO v_fo_res
          FROM a_skd_apply_functional_options_to_report(v_orig_report, v_func_opts);
        v_report := v_fo_res.out_report;
        v_disabled_fields := v_fo_res.out_disabled_fields;
        v_disabled_params := v_fo_res.out_disabled_params;

        SELECT r.out_variant_name, r.out_base_variant, r.out_is_custom, r.out_refresh_diags
          INTO v_variant, v_base_variant, v_is_custom_var, v_var_diags
          FROM a_skd_resolve_effective_base_variant(v_refs, ctx, v_orig_report, in_json->>'variantName') r;

        IF NOT v_validate_only OR v_clear_legacy THEN
            -- A row lock alone cannot serialize the first two writers of an absent key.
            PERFORM pg_advisory_xact_lock(hashtext(current_schema() || '.a_skd_user_settings'),
                hashtext(jsonb_build_array(ctx.current_user_ref, ctx.site, v_report_code, v_variant, v_settings_key)::text));
            SELECT s.generation, nullif(s.settings, 'null'::jsonb) INTO v_generation, v_saved_user_settings
              FROM a_skd_user_settings s
             WHERE s.user_ref = ctx.current_user_ref AND s.site = ctx.site
               AND s.report_code = v_report_code AND s.variant_name = v_variant AND s.settings_key = v_settings_key;
            v_generation := coalesce(v_generation, 0);
            IF v_expected_gen IS NOT NULL AND v_generation <> v_expected_gen THEN
                out_json := jsonb_build_object(
                    'saved', false, 'reset', false, 'deleted', false, 'conflict', true,
                    'generation', v_generation, 'schemaVersion', v_pg_version,
                    'variantName', v_variant, 'settingsKey', v_settings_key);
                RETURN;
            END IF;
        END IF;

        IF v_action = 'settings_delete' AND v_saved_user_settings IS NULL THEN
            out_json := jsonb_build_object('deleted', false, 'conflict', false,
                'generation', v_generation, 'settingsKey', v_settings_key);
            RETURN;
        END IF;

        IF v_action = 'settings_save' THEN
            SELECT r.out_resolved, r.out_diagnostics, r.out_is_wire
              INTO v_resolved_settings, v_refresh_diags, v_is_wire
              FROM a_skd_resolve_user_settings_wire(v_refs, v_orig_report, v_base_variant, v_active_user_settings, v_func_opts) r;

            SELECT d->>'message' INTO v_val_err
              FROM jsonb_array_elements(coalesce(v_refresh_diags, '[]'::jsonb)) d
             WHERE d->>'code' = 'functional_option_disabled'
             LIMIT 1;
            IF v_val_err IS NOT NULL THEN
                CALL a_log_error(result.msg, result.failed, v_val_err);
                RETURN;
            END IF;

            SELECT s.out_variant INTO v_base_variant
              FROM a_skd_sanitize_variant_for_functional_options(
                  v_base_variant, v_orig_report.public_fields, v_orig_report.parameters, v_func_opts, true
              ) s;

            -- Wave 2: Resolve & validate any multi-segment dot-walk paths (rejects md_union traversal!)
            SELECT coalesce(array_agg(DISTINCT x ORDER BY x), ARRAY[]::text[]) INTO v_dot_paths
              FROM unnest(a_skd_collect_active_dot_paths(v_resolved_settings) || a_skd_collect_active_dot_paths(v_base_variant)) x;
            IF cardinality(v_dot_paths) > 0 THEN
                SELECT d.out_extra_public_fields, d.out_error
                  INTO v_deref_extra_fields, v_val_err
                  FROM a_skd_build_deref_query(v_refs, '', v_report, v_dot_paths) d;
                IF v_val_err IS NOT NULL THEN
                    CALL a_log_error(result.msg, result.failed, v_val_err);
                    RETURN;
                END IF;
                IF jsonb_array_length(coalesce(v_deref_extra_fields, '[]'::jsonb)) > 0 THEN
                    v_report.public_fields := coalesce(v_report.public_fields, '[]'::jsonb) || v_deref_extra_fields;
                END IF;
            END IF;

            v_user_filters := coalesce(v_resolved_settings->'filter', '[]'::jsonb);
            v_val_err := a_skd_validate_filters(v_user_filters, v_report.public_fields);
            IF v_val_err IS NOT NULL THEN
                CALL a_log_error(result.msg, result.failed, v_val_err);
                RETURN;
            END IF;

            SELECT r.out_filters INTO v_fixed_filters
              FROM a_skd_strip_disabled_filters(
                  coalesce(v_report.fixed_settings->'filter', '[]'::jsonb),
                  v_orig_report.public_fields, v_orig_report.parameters, v_func_opts
              ) r;
            v_conflict := a_skd_check_fixed_filter_conflict(coalesce(v_fixed_filters, '[]'::jsonb), v_user_filters);
            IF v_conflict IS NOT NULL THEN
                CALL a_log_error(result.msg, result.failed, v_conflict);
                RETURN;
            END IF;

            IF NOT v_validate_only AND NOT v_is_wire
               AND (NOT v_active_user_settings ? 'parameters' OR jsonb_typeof(v_active_user_settings->'parameters')='object') THEN
                IF v_saved_user_settings IS NOT NULL AND NOT a_skd_is_wire_settings(v_saved_user_settings)
                   AND jsonb_typeof(v_saved_user_settings->'parameters')='object' THEN
                    v_active_user_settings := jsonb_set(v_active_user_settings,'{parameters}',
                        ((v_saved_user_settings->'parameters') - v_disabled_params) || coalesce(v_active_user_settings->'parameters','{}'));
                    v_resolved_settings := jsonb_set(v_resolved_settings,'{parameters}',
                        ((v_saved_user_settings->'parameters') - v_disabled_params) || coalesce(v_resolved_settings->'parameters','{}'));
                END IF;
            END IF;

            v_eff_variant := a_skd_merge_variant_settings(v_report, v_base_variant, v_resolved_settings);
            PERFORM a_skd_check_parameters(v_report,v_eff_variant,a_skd_parameter_values(v_report,v_eff_variant,'{}'));

            IF v_validate_only THEN
                IF v_clear_legacy AND v_saved_user_settings IS NOT NULL THEN
                    UPDATE a_skd_user_settings SET generation = generation + 1, settings = 'null'::jsonb,
                        label = '', schema_version = v_pg_version, updated_at = clock_timestamp()
                     WHERE user_ref = ctx.current_user_ref AND site = ctx.site
                       AND report_code = v_report_code AND variant_name = v_variant AND settings_key = v_settings_key;
                END IF;
                out_json := jsonb_build_object(
                    'saved', true,
                    'validated', true,
                    'schemaVersion', v_pg_version,
                    'variantName', v_variant,
                    'settingsKey', v_settings_key,
                    'effectiveSettings', a_skd_build_effective_settings_dto(v_eff_variant),
                    'refreshDiagnostics', v_var_diags || v_refresh_diags
                );
                RETURN;
            END IF;
        ELSE
            v_settings_label := '';
            v_active_user_settings := 'null'::jsonb;
        END IF;

        v_generation := v_generation + 1;
        INSERT INTO a_skd_user_settings (
            user_ref, site, report_code, variant_name, settings_key, generation, label, schema_version, settings, updated_at
        ) VALUES (
            ctx.current_user_ref, ctx.site, v_report_code, v_variant, v_settings_key,
            v_generation, v_settings_label, v_pg_version, v_active_user_settings, clock_timestamp()
        )
        ON CONFLICT (user_ref, site, report_code, variant_name, settings_key) DO UPDATE
            SET generation = EXCLUDED.generation,
                label = EXCLUDED.label,
                schema_version = EXCLUDED.schema_version,
                settings = EXCLUDED.settings,
                updated_at = EXCLUDED.updated_at;

        IF v_action <> 'settings_save' THEN
            out_json := jsonb_build_object(
                CASE WHEN v_action = 'settings_reset' THEN 'reset' ELSE 'deleted' END, true,
                'generation', v_generation, 'conflict', false, 'variantName', v_variant, 'settingsKey', v_settings_key);
            RETURN;
        END IF;

        out_json := jsonb_build_object(
            'saved', true,
            'conflict', false,
            'generation', v_generation,
            'schemaVersion', v_pg_version,
            'variantName', v_variant,
            'settingsKey', v_settings_key,
            'effectiveSettings', a_skd_build_effective_settings_dto(v_eff_variant),
            'refreshDiagnostics', v_var_diags || v_refresh_diags
        );
        RETURN;

    -- -----------------------------------------------------------------------
    -- ACTION: settings_list
    -- -----------------------------------------------------------------------
    ELSIF v_action = 'settings_list' THEN
        v_report_code := in_json->>'reportCode';
        IF NOT a_skd_can_read_report(ctx, v_report_code) THEN
            CALL a_log_error(result.msg, result.failed, 'Report access denied.');
            RETURN;
        END IF;
        SELECT * INTO STRICT v_report
          FROM a_skd_report_map m
         WHERE m.site = ctx.site AND m.report_code = v_report_code AND m.enabled;
        SELECT r.out_variant_name INTO v_variant
          FROM a_skd_resolve_effective_base_variant(v_refs, ctx, v_report, in_json->>'variantName') r;

        SELECT coalesce(jsonb_agg(jsonb_build_object(
            'settingsKey', s.settings_key,
            'label', coalesce(nullif(s.label, ''), s.settings_key),
            'generation', s.generation,
            'updatedAt', floor(extract(epoch FROM s.updated_at) * 1000)::bigint
        ) ORDER BY s.settings_key), '[]'::jsonb)
          INTO v_entries
          FROM a_skd_user_settings s
         WHERE s.user_ref = ctx.current_user_ref
           AND s.site = ctx.site
           AND s.report_code = v_report_code
           AND s.variant_name = v_variant AND s.settings <> 'null'::jsonb;
        out_json := jsonb_build_object('entries', v_entries);
        RETURN;

    -- -----------------------------------------------------------------------
    -- ACTIONS: variant_list / variant_read / variant_save / variant_delete (SKB-10)
    -- -----------------------------------------------------------------------
    ELSIF v_action = 'variant_list' THEN
        v_report_code := in_json->>'reportCode';
        IF NOT a_skd_can_read_report(ctx, v_report_code) THEN
            CALL a_log_error(result.msg, result.failed, 'Report access denied.');
            RETURN;
        END IF;
        SELECT * INTO STRICT v_report
          FROM a_skd_report_map m
         WHERE m.site = ctx.site AND m.report_code = v_report_code AND m.enabled;

        SELECT coalesce(jsonb_agg(jsonb_build_object(
            'variantKey', elem->>'name',
            'name', elem->>'name',
            'presentation', coalesce(elem->>'presentation', elem->>'name'),
            'isShared', true,
            'isOwner', false,
            'source', 'schema'
        )), '[]'::jsonb)
          INTO v_entries
          FROM jsonb_array_elements(coalesce(v_report.variants, '[]'::jsonb)) elem;
        out_json := jsonb_build_object('variants', v_entries || a_skd_list_custom_variants(ctx, v_report_code));
        RETURN;

    ELSIF v_action = 'variant_read' THEN
        v_report_code := in_json->>'reportCode';
        v_variant_key := nullif(btrim(coalesce(in_json->>'variantKey', '')), '');
        IF NOT a_skd_can_read_report(ctx, v_report_code) THEN
            CALL a_log_error(result.msg, result.failed, 'Report access denied.');
            RETURN;
        END IF;
        IF v_variant_key IS NULL THEN
            CALL a_log_error(result.msg, result.failed, 'Missing variantKey for variant_read.');
            RETURN;
        END IF;
        SELECT * INTO STRICT v_report
          FROM a_skd_report_map m
         WHERE m.site = ctx.site AND m.report_code = v_report_code AND m.enabled;

        SELECT * INTO v_var_row
          FROM a_skd_report_variants v
         WHERE v.site = ctx.site
           AND v.report_code = v_report_code
           AND v.variant_key = v_variant_key
           AND (v.owner_user_ref = ctx.current_user_ref OR v.is_shared)
         ORDER BY (v.owner_user_ref = ctx.current_user_ref) DESC, v.updated_at DESC
         LIMIT 1;
        IF NOT FOUND THEN
            out_json := NULL;
            RETURN;
        END IF;

        v_func_opts := a_skd_functional_options(ctx);
        v_base_variant := a_skd_get_base_variant(v_report, v_var_row.base_variant);
        SELECT r.out_resolved, r.out_diagnostics INTO v_resolved_settings, v_refresh_diags
          FROM a_skd_resolve_user_settings_wire(v_refs, v_report, v_base_variant, v_var_row.settings, v_func_opts) r;

        out_json := jsonb_build_object(
            'variant', jsonb_build_object(
                'variantKey', v_var_row.variant_key,
                'name', v_var_row.variant_key,
                'presentation', v_var_row.presentation,
                'isShared', v_var_row.is_shared,
                'isOwner', (v_var_row.owner_user_ref = ctx.current_user_ref),
                'baseVariant', v_var_row.base_variant,
                'source', CASE WHEN v_var_row.is_shared THEN 'shared' ELSE 'user' END,
                'updatedAt', v_var_row.updated_at
            ),
            'settings', v_var_row.settings,
            'resolvedSettings', v_resolved_settings,
            'refreshed', (jsonb_array_length(v_refresh_diags) > 0),
            'refreshDiagnostics', v_refresh_diags
        );
        RETURN;

    ELSIF v_action = 'variant_save' THEN
        v_report_code := in_json->>'reportCode';
        v_variant_key := nullif(btrim(coalesce(in_json->>'variantKey', '')), '');
        v_variant_pres := nullif(btrim(coalesce(in_json->>'presentation', '')), '');
        v_is_shared := coalesce((in_json->>'isShared')::boolean, false);
        v_active_user_settings := in_json->'settings';

        IF NOT a_skd_can_read_report(ctx, v_report_code) THEN
            CALL a_log_error(result.msg, result.failed, 'Report access denied.');
            RETURN;
        END IF;
        IF v_variant_key IS NULL OR length(v_variant_key) > 128 THEN
            CALL a_log_error(result.msg, result.failed, 'Invalid variantKey (1..128 characters required).');
            RETURN;
        END IF;
        IF v_variant_pres IS NULL OR length(v_variant_pres) > 256 THEN
            CALL a_log_error(result.msg, result.failed, 'Invalid variant presentation (1..256 characters required).');
            RETURN;
        END IF;
        IF v_active_user_settings IS NULL OR jsonb_typeof(v_active_user_settings) <> 'object' THEN
            CALL a_log_error(result.msg, result.failed, 'Invalid variant settings object.');
            RETURN;
        END IF;

        SELECT * INTO STRICT v_report
          FROM a_skd_report_map m
         WHERE m.site = ctx.site AND m.report_code = v_report_code AND m.enabled;

        IF EXISTS (
            SELECT 1 FROM jsonb_array_elements(coalesce(v_report.variants, '[]'::jsonb)) elem
             WHERE elem->>'name' = v_variant_key
        ) THEN
            CALL a_log_error(result.msg, result.failed, format('Built-in variant "%s" cannot be overwritten; save under a new variant key.', v_variant_key));
            RETURN;
        END IF;

        IF v_is_shared THEN
            SELECT EXISTS (
                SELECT 1 FROM a_auth_user u
                 WHERE u.id = ctx.current_user_ref
                   AND (coalesce(u.dba, false) OR coalesce(u.dev, false))
            ) INTO v_can_share;
            IF NOT v_can_share THEN
                CALL a_log_error(result.msg, result.failed, 'Saving shared report variants requires administrator or developer privileges.');
                RETURN;
            END IF;
        END IF;

        -- SKV2-01: Enforce functional_options fail-closed on variant_save!
        v_func_opts := a_skd_functional_options(ctx);
        v_orig_report := v_report;
        SELECT * INTO v_fo_res
          FROM a_skd_apply_functional_options_to_report(v_orig_report, v_func_opts);
        v_report := v_fo_res.out_report;
        v_disabled_fields := v_fo_res.out_disabled_fields;
        v_disabled_params := v_fo_res.out_disabled_params;

        v_base_var_name := a_skd_resolve_variant_name(v_orig_report, in_json->>'baseVariant');
        v_base_variant := a_skd_get_base_variant(v_orig_report, v_base_var_name);

        SELECT r.out_resolved, r.out_diagnostics INTO v_resolved_settings, v_refresh_diags
          FROM a_skd_resolve_user_settings_wire(v_refs, v_orig_report, v_base_variant, v_active_user_settings, v_func_opts) r;

        SELECT d->>'message' INTO v_val_err
          FROM jsonb_array_elements(coalesce(v_refresh_diags, '[]'::jsonb)) d
         WHERE d->>'code' = 'functional_option_disabled'
         LIMIT 1;
        IF v_val_err IS NOT NULL THEN
            CALL a_log_error(result.msg, result.failed, v_val_err);
            RETURN;
        END IF;

        SELECT s.out_variant INTO v_base_variant
          FROM a_skd_sanitize_variant_for_functional_options(
              v_base_variant, v_orig_report.public_fields, v_orig_report.parameters, v_func_opts, true
          ) s;

        SELECT coalesce(array_agg(DISTINCT x ORDER BY x), ARRAY[]::text[]) INTO v_dot_paths
          FROM unnest(a_skd_collect_active_dot_paths(v_resolved_settings) || a_skd_collect_active_dot_paths(v_base_variant)) x;
        IF cardinality(v_dot_paths) > 0 THEN
            SELECT d.out_extra_public_fields, d.out_error
              INTO v_deref_extra_fields, v_val_err
              FROM a_skd_build_deref_query(v_refs, '', v_report, v_dot_paths) d;
            IF v_val_err IS NOT NULL THEN
                CALL a_log_error(result.msg, result.failed, v_val_err);
                RETURN;
            END IF;
            IF jsonb_array_length(coalesce(v_deref_extra_fields, '[]'::jsonb)) > 0 THEN
                v_report.public_fields := coalesce(v_report.public_fields, '[]'::jsonb) || v_deref_extra_fields;
            END IF;
        END IF;

        v_user_filters := coalesce(v_resolved_settings->'filter', '[]'::jsonb);
        v_val_err := a_skd_validate_filters(v_user_filters, v_report.public_fields);
        IF v_val_err IS NOT NULL THEN
            CALL a_log_error(result.msg, result.failed, v_val_err);
            RETURN;
        END IF;
        SELECT r.out_filters INTO v_fixed_filters
          FROM a_skd_strip_disabled_filters(
              coalesce(v_report.fixed_settings->'filter', '[]'::jsonb),
              v_orig_report.public_fields, v_orig_report.parameters, v_func_opts
          ) r;
        v_conflict := a_skd_check_fixed_filter_conflict(coalesce(v_fixed_filters, '[]'::jsonb), v_user_filters);
        IF v_conflict IS NOT NULL THEN
            CALL a_log_error(result.msg, result.failed, v_conflict);
            RETURN;
        END IF;

        v_eff_variant := a_skd_merge_variant_settings(v_report, v_base_variant, v_resolved_settings);
        PERFORM a_skd_check_parameters(v_report, v_eff_variant, a_skd_parameter_values(v_report, v_eff_variant, '{}'));

        BEGIN
            INSERT INTO a_skd_report_variants (
                site, report_code, variant_key, presentation, owner_user_ref, is_shared, base_variant, settings, created_at, updated_at
            ) VALUES (
                ctx.site, v_report_code, v_variant_key, v_variant_pres, ctx.current_user_ref,
                v_is_shared, v_base_var_name, v_active_user_settings, clock_timestamp(), clock_timestamp()
            )
            ON CONFLICT (site, report_code, owner_user_ref, variant_key) DO UPDATE
                SET presentation = EXCLUDED.presentation,
                    is_shared = EXCLUDED.is_shared,
                    base_variant = EXCLUDED.base_variant,
                    settings = EXCLUDED.settings,
                    updated_at = EXCLUDED.updated_at
            RETURNING * INTO v_var_row;
        EXCEPTION WHEN unique_violation THEN
            RAISE EXCEPTION USING ERRCODE = 'P2001', MESSAGE = 'A shared variant with this key already exists. Choose another key.';
        END;

        out_json := jsonb_build_object(
            'saved', true,
            'variant', jsonb_build_object(
                'variantKey', v_var_row.variant_key,
                'name', v_var_row.variant_key,
                'presentation', v_var_row.presentation,
                'isShared', v_var_row.is_shared,
                'isOwner', true,
                'baseVariant', v_var_row.base_variant,
                'source', CASE WHEN v_var_row.is_shared THEN 'shared' ELSE 'user' END,
                'updatedAt', v_var_row.updated_at
            )
        );
        RETURN;

    ELSIF v_action = 'variant_delete' THEN
        v_report_code := in_json->>'reportCode';
        v_variant_key := nullif(btrim(coalesce(in_json->>'variantKey', '')), '');
        IF NOT a_skd_can_read_report(ctx, v_report_code) THEN
            CALL a_log_error(result.msg, result.failed, 'Report access denied.');
            RETURN;
        END IF;
        IF v_variant_key IS NULL THEN
            CALL a_log_error(result.msg, result.failed, 'Missing variantKey for variant_delete.');
            RETURN;
        END IF;

        SELECT EXISTS (
            SELECT 1 FROM a_auth_user u
             WHERE u.id = ctx.current_user_ref
               AND (coalesce(u.dba, false) OR coalesce(u.dev, false))
        ) INTO v_can_share;

        DELETE FROM a_skd_report_variants v
         WHERE v.site = ctx.site
           AND v.report_code = v_report_code
           AND v.variant_key = v_variant_key
           AND (v.owner_user_ref = ctx.current_user_ref OR (v.is_shared AND v_can_share));
        out_json := jsonb_build_object('deleted', FOUND, 'variantKey', v_variant_key);
        RETURN;

    -- -----------------------------------------------------------------------
    -- ACTION: fields_expand (Wave 2: lazy recursive attr_ref tree expansion; forbids md_union!)
    -- -----------------------------------------------------------------------
    ELSIF v_action = 'fields_expand' THEN
        v_report_code := in_json->>'reportCode';
        IF NOT a_skd_can_read_report(ctx, v_report_code) THEN
            CALL a_log_error(result.msg, result.failed, 'Report access denied.');
            RETURN;
        END IF;
        SELECT * INTO STRICT v_report
          FROM a_skd_report_map m
         WHERE m.site = ctx.site AND m.report_code = v_report_code AND m.enabled;

        v_func_opts := a_skd_functional_options(ctx);
        SELECT e.out_children, e.out_error
          INTO v_expand_children, v_val_err
          FROM a_skd_expand_ref_children(v_refs, v_report, in_json->'pathIds', v_func_opts) e;
        IF v_val_err IS NOT NULL THEN
            CALL a_log_error(result.msg, result.failed, v_val_err);
            RETURN;
        END IF;

        out_json := jsonb_build_object(
            'reportCode', v_report_code,
            'pathIds', in_json->'pathIds',
            'children', coalesce(v_expand_children, '[]'::jsonb)
        );
        RETURN;

    ELSE
        CALL a_log_error(result.msg, result.failed, 'Unsupported SKD action: ' || coalesce(v_action, '<NULL>'));
    END IF;
EXCEPTION WHEN SQLSTATE 'P2001' THEN
    CALL a_log_error(result.msg,result.failed,SQLERRM);
END;
$$;
REVOKE ALL ON PROCEDURE a_call_skd_report(a_ctx, a_result, jsonb, jsonb) FROM PUBLIC, r1_runtime;

-- UNF-SKD-03: Server-side SQL helper for headless/embedded SKD execution from forms and data processors
-- (e.g. non-navigation dashboard widgets with include_in_interface$: false such as ПульсБизнеса).
-- Always delegates to a_call_skd_report under caller ctx with full RLS and capability enforcement.
-- Pass in_auto_close => true (or a stable in_window_id) for dashboard widgets to avoid evicting user tabs under the 25-instance quota.
DROP FUNCTION IF EXISTS a_skd_execute_report(a_ctx, text, text, jsonb, jsonb, jsonb, text) CASCADE;
DROP FUNCTION IF EXISTS a_skd_execute_report(a_ctx, text, text, jsonb, jsonb, jsonb, text, boolean) CASCADE;
CREATE OR REPLACE FUNCTION a_skd_execute_report(
    ctx a_ctx,
    in_report_code text,
    in_variant_name text DEFAULT NULL,
    in_params jsonb DEFAULT '{}'::jsonb,
    in_user_settings jsonb DEFAULT NULL,
    in_fixed_filters jsonb DEFAULT NULL,
    in_window_id text DEFAULT NULL,
    in_auto_close boolean DEFAULT false
) RETURNS jsonb
LANGUAGE plpgsql AS
$$
DECLARE
    v_res a_result;
    v_req jsonb;
    v_out jsonb;
    v_res_id text;
BEGIN
    v_req := jsonb_strip_nulls(jsonb_build_object(
        'action', 'execute',
        'reportCode', in_report_code,
        'variantName', in_variant_name,
        'windowId', coalesce(nullif(btrim(coalesce(in_window_id, '')), ''), 'headless_' || replace(gen_random_uuid()::text, '-', '')),
        'parameters', coalesce(in_params, '{}'::jsonb),
        'userSettings', in_user_settings,
        'fixedFilters', in_fixed_filters
    ));
    CALL a_call_skd_report(ctx, v_res, v_req, v_out);
    IF coalesce(v_res.failed, false) THEN
        RAISE EXCEPTION '%', coalesce((
            SELECT string_agg(m, '; ') FROM unnest(v_res.msg) m
        ), 'SKD headless execution failed') USING ERRCODE = 'P2001';
    END IF;
    IF coalesce(in_auto_close, false) THEN
        v_res_id := v_out->'meta'->>'resultId';
        IF v_res_id IS NOT NULL THEN
            DELETE FROM a_skd_result_instance
             WHERE result_id = v_res_id
               AND site = ctx.site
               AND user_ref = ctx.current_user_ref;
        END IF;
    END IF;
    RETURN v_out;
END;
$$;
REVOKE ALL ON FUNCTION a_skd_execute_report(a_ctx, text, text, jsonb, jsonb, jsonb, text, boolean) FROM PUBLIC, r1_runtime;
