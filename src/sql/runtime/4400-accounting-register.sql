-- Accounting Charts of Accounts, ExtDimensions (Subconto), and Accounting Registers runtime.
-- Accounting register physical auxiliary tables ($ed, $at0..$atM, $ct),
-- validation rules, totals window options, totals splitting, and Balance/Turnovers anchors.

CREATE TABLE IF NOT EXISTS a_accounting_binding_store (
    id integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
    bindings jsonb NOT NULL DEFAULT '{"coa":{},"register":{}}'::jsonb
);
REVOKE ALL ON TABLE a_accounting_binding_store FROM PUBLIC, r1_runtime;

-- Previous configuration defaults are private publication state. They let a later
-- save distinguish an operator edit from a change to an accounting definition.
CREATE TABLE IF NOT EXISTS a_accounting_predefined_defaults (
    type_id text NOT NULL,
    ref uuid NOT NULL,
    spec jsonb NOT NULL,
    PRIMARY KEY (type_id, ref)
);
REVOKE ALL ON TABLE a_accounting_predefined_defaults FROM PUBLIC, r1_runtime;

-- Use stable flag ids, including when a column is renamed by restructuring.
CREATE OR REPLACE FUNCTION a_accounting_default_values(in_value jsonb, in_columns jsonb)
RETURNS jsonb LANGUAGE sql IMMUTABLE AS $$
    SELECT coalesce(jsonb_object_agg(k, in_value -> v), '{}'::jsonb)
      FROM jsonb_each_text(in_columns) c(k,v)
     WHERE in_value ? v
$$;
REVOKE ALL ON FUNCTION a_accounting_default_values(jsonb,jsonb) FROM PUBLIC, r1_runtime;

CREATE OR REPLACE PROCEDURE a_accounting_publish_defaults(
    in_type_id text, in_table text, in_coa jsonb, in_desired jsonb
) LANGUAGE plpgsql AS $$
DECLARE
    id_ref uuid := (in_desired->>'ref$')::uuid;
    ext text := in_coa->>'ext_dim_field';
    kind text := in_coa->>'ext_dim_kind_field';
    previous jsonb;
    actual jsonb;
    spec jsonb;
    cols jsonb;
    row_cols jsonb;
    patch jsonb := '{}';
    updated jsonb := '[]';
    desired_rows jsonb := '[]';
    live_rows jsonb;
    wanted jsonb;
    prior jsonb;
    live jsonb;
    item record;
    targets text;
    sources text;
BEGIN
    SELECT d.spec INTO previous FROM a_accounting_predefined_defaults d
     WHERE d.type_id=in_type_id AND d.ref=id_ref;
    SELECT coalesce(jsonb_object_agg(f.field_id, f.field_name), '{}') INTO cols
      FROM a_type_field_map f WHERE f.owner_id=in_type_id AND (
        f.field_name IN ('code$', 'description$', 'parent$', 'order$', 'account_type$', 'off_balance$', 'type$')
        OR f.field_id IN (SELECT x->>'id' FROM jsonb_array_elements(in_coa->'accounting_flags') x));
    spec := a_accounting_default_values(in_desired, cols);
    IF ext IS NOT NULL THEN
        SELECT coalesce(jsonb_object_agg(x->>'id', x->>'col'), '{}') ||
            jsonb_build_object('turn', in_coa->>'ext_dim_to_field', 'pre', 'predefined$', 'kind', kind)
          INTO row_cols FROM jsonb_array_elements(in_coa->'ext_dimension_accounting_flags') x;
        SELECT coalesce(jsonb_agg(a_accounting_default_values(x, row_cols) ORDER BY n), '[]')
          INTO desired_rows FROM jsonb_array_elements(in_desired->ext) WITH ORDINALITY t(x,n);
        spec := spec || jsonb_build_object('rows', desired_rows);
    END IF;
    IF spec = previous THEN RETURN; END IF;
    EXECUTE format('SELECT to_jsonb(t) FROM %I t WHERE t."ref$"=$1 FOR UPDATE', in_table)
        INTO STRICT actual USING id_ref;

    -- On the first upgrade existing fields have no known baseline. Preserve them.
    -- Changed account properties are authoritative. Locally edited presentations
    -- and codes survive even when the templates for them have also changed.
    FOR item IN SELECT key, value FROM jsonb_each_text(cols) LOOP
        IF previous IS NOT NULL AND previous->item.key IS DISTINCT FROM spec->item.key AND
            (item.value NOT IN ('code$', 'description$', 'order$') OR
                actual->item.value IS NOT DISTINCT FROM previous->item.key) THEN
            patch := patch || jsonb_build_object(item.value, spec->item.key);
        END IF;
    END LOOP;

    IF ext IS NOT NULL AND previous->'rows' IS DISTINCT FROM desired_rows THEN
        live_rows := coalesce(actual->ext, '[]');
        -- Match a row by kind reference. Neither its position nor its label is an identity.
        FOR wanted IN SELECT value FROM jsonb_array_elements(desired_rows) LOOP
            SELECT x INTO prior FROM jsonb_array_elements(previous->'rows') x WHERE x->'kind'=wanted->'kind';
            SELECT x INTO live FROM jsonb_array_elements(live_rows) x WHERE x->kind=wanted->'kind';
            IF live IS NULL THEN
                SELECT x INTO STRICT live FROM jsonb_array_elements(in_desired->ext) x WHERE x->kind=wanted->'kind';
            ELSE
                FOR item IN SELECT key, value FROM jsonb_each_text(row_cols) LOOP
                    IF item.key='pre' OR (prior IS NOT NULL AND prior->item.key IS DISTINCT FROM wanted->item.key) THEN
                        live := live || jsonb_build_object(item.value, wanted->item.key);
                    END IF;
                END LOOP;
            END IF;
            updated := updated || jsonb_build_array(live);
        END LOOP;
        -- An excluded kind becomes a user row. Keep other user rows in their own order.
        SELECT updated || coalesce(jsonb_agg(x || '{"predefined$":false}'::jsonb ORDER BY n), '[]')
          INTO updated FROM jsonb_array_elements(live_rows) WITH ORDINALITY t(x,n)
         WHERE NOT EXISTS (SELECT FROM jsonb_array_elements(desired_rows) d WHERE d->'kind'=x->kind);
        IF jsonb_array_length(updated) > (in_coa->>'max_ext_dimension_count')::integer THEN
            RAISE EXCEPTION 'Account % in % exceeds MaxExtDimensionCount after merging user rows', id_ref, in_table;
        END IF;
        IF updated IS DISTINCT FROM live_rows THEN
            patch := patch || jsonb_build_object(ext, updated);
        END IF;
    END IF;
    IF patch <> '{}' THEN
        SELECT string_agg(format('%I', k), ', ' ORDER BY k), string_agg(format('v.%I', k), ', ' ORDER BY k)
          INTO targets, sources FROM jsonb_object_keys(patch) k;
        EXECUTE format('UPDATE %I t SET (%s) = (SELECT %s FROM jsonb_populate_record(t, $1) v) WHERE t."ref$"=$2',
            in_table, targets, sources) USING patch, id_ref;
    END IF;
    INSERT INTO a_accounting_predefined_defaults(type_id,ref,spec) VALUES (in_type_id,id_ref,spec)
    ON CONFLICT (type_id,ref) DO UPDATE SET spec=EXCLUDED.spec;
END $$;
REVOKE ALL ON PROCEDURE a_accounting_publish_defaults(text,text,jsonb,jsonb) FROM PUBLIC, r1_runtime;

CREATE TABLE IF NOT EXISTS a_accounting_coa_binding (
    coa_type_id text PRIMARY KEY,
    table_name text NOT NULL,
    ref_domain text NOT NULL,
    code_mask text NOT NULL DEFAULT '',
    auto_order_by_code boolean NOT NULL DEFAULT true,
    order_length integer NOT NULL DEFAULT 10,
    max_ext_dimension_count integer NOT NULL DEFAULT 0,
    plan_type_id text,
    plan_table text,
    plan_ref_domain text,
    ext_dim_field text,
    ext_dim_kind_field text,
    ext_dim_to_field text,
    accounting_flags jsonb NOT NULL DEFAULT '[]'::jsonb,
    ext_dimension_accounting_flags jsonb NOT NULL DEFAULT '[]'::jsonb
);
REVOKE ALL ON TABLE a_accounting_coa_binding FROM PUBLIC, r1_runtime;
GRANT SELECT ON TABLE a_accounting_coa_binding TO r1_runtime;

CREATE TABLE IF NOT EXISTS a_accounting_register_binding (
    type_id text PRIMARY KEY,
    hex text NOT NULL,
    table_name text NOT NULL,
    coa_type_id text NOT NULL,
    coa_table text NOT NULL,
    coa_ref_domain text NOT NULL,
    plan_type_id text,
    plan_table text,
    plan_ref_domain text,
    ext_dim_union_type_id text,
    ext_dim_union_type_name text,
    recorder_domain text NOT NULL,
    correspondence boolean NOT NULL,
    period_adjustment_length integer NOT NULL DEFAULT 0,
    max_ext_dimension_count integer NOT NULL DEFAULT 0,
    enable_totals_splitting boolean NOT NULL DEFAULT false,
    dimensions jsonb NOT NULL DEFAULT '[]'::jsonb,
    resources jsonb NOT NULL DEFAULT '[]'::jsonb,
    ext_slots_dr jsonb NOT NULL DEFAULT '[]'::jsonb,
    ext_slots_cr jsonb NOT NULL DEFAULT '[]'::jsonb,
    ext_slots_single jsonb NOT NULL DEFAULT '[]'::jsonb
);
REVOKE ALL ON TABLE a_accounting_register_binding FROM PUBLIC, r1_runtime;
GRANT SELECT ON TABLE a_accounting_register_binding TO r1_runtime;

CREATE TABLE IF NOT EXISTS a_accounting_register_options (
    type_id text PRIMARY KEY,
    last_period timestamp without time zone NOT NULL DEFAULT '0001-01-01 00:00:00'::timestamp,
    min_calculated_period timestamp without time zone NOT NULL DEFAULT '0001-01-01 00:00:00'::timestamp,
    actual_period boolean NOT NULL DEFAULT true,
    use_totals boolean NOT NULL DEFAULT true,
    use_splitter boolean NOT NULL DEFAULT true,
    min_period timestamp without time zone NOT NULL DEFAULT '3999-11-01 00:00:00'::timestamp,
    needs_full_rebuild boolean NOT NULL DEFAULT false
);
-- Keep a stored choice while metadata disables splitting. Do not replace a
-- user's saved switch during an upgrade or a subsequent publication.
ALTER TABLE a_accounting_register_options ALTER COLUMN use_splitter SET DEFAULT true;
-- NULL keeps the dynamic checks. A publication with literal grants can
-- use the existing options read to distinguish the actual AT/CT families.
ALTER TABLE a_accounting_register_options ADD COLUMN IF NOT EXISTS unfiltered_totals text[];
REVOKE ALL ON TABLE a_accounting_register_options FROM PUBLIC, r1_runtime;

-- Totals partitions are transaction reservations. No persistent counter
-- is needed. An unused counter in a pre-upgrade schema carries no data.

CREATE TABLE IF NOT EXISTS a_accounting_account_meta (
    coa_type_id text NOT NULL,
    account_ref uuid NOT NULL,
    parent_ref uuid,
    code text NOT NULL,
    account_type smallint NOT NULL,
    off_balance boolean NOT NULL,
    ext_dim_count smallint NOT NULL,
    flags jsonb NOT NULL DEFAULT '{}'::jsonb,
    PRIMARY KEY (coa_type_id, account_ref)
);
ALTER TABLE a_accounting_account_meta ENABLE ROW LEVEL SECURITY;
CREATE INDEX IF NOT EXISTS a_accounting_account_meta_parent_idx
    ON a_accounting_account_meta (coa_type_id, parent_ref, account_ref);
REVOKE ALL ON TABLE a_accounting_account_meta FROM PUBLIC, r1_runtime;
GRANT SELECT ON TABLE a_accounting_account_meta TO r1_runtime;

CREATE TABLE IF NOT EXISTS a_accounting_account_ext_dim (
    coa_type_id text NOT NULL,
    account_ref uuid NOT NULL,
    line_no smallint NOT NULL,
    kind_ref uuid NOT NULL,
    turnovers_only boolean NOT NULL DEFAULT false,
    flags jsonb NOT NULL DEFAULT '{}'::jsonb,
    PRIMARY KEY (coa_type_id, account_ref, line_no),
    UNIQUE (coa_type_id, account_ref, kind_ref)
);
CREATE INDEX IF NOT EXISTS a_accounting_account_ext_dim_kind_idx
    ON a_accounting_account_ext_dim (coa_type_id, kind_ref, account_ref, line_no);
ALTER TABLE a_accounting_account_ext_dim ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE a_accounting_account_ext_dim FROM PUBLIC, r1_runtime;
GRANT SELECT ON TABLE a_accounting_account_ext_dim TO r1_runtime;

CREATE TABLE IF NOT EXISTS a_accounting_aux_relation (
    register_type_id text NOT NULL,
    rel_kind text NOT NULL,
    rel_name name NOT NULL,
    ext_count smallint,
    signature text NOT NULL,
    PRIMARY KEY (register_type_id, rel_kind)
);
REVOKE ALL ON TABLE a_accounting_aux_relation FROM PUBLIC, r1_runtime;

-- A strict query compares contributions per returned group before exposing
-- any values. A scalar count is enough for an ungrouped source. For grouped
-- reads, compare the keys and counts so different groups cannot cancel out.
-- Only the configuration owner can install or register a scope.
CREATE OR REPLACE PROCEDURE a_accounting_define_scope(in_shape text, in_query text)
LANGUAGE plpgsql AS $$
DECLARE
    fn text := 'a_acc_scope_' || right(in_shape,16);
    target regprocedure;
BEGIN
    IF in_shape IS NULL OR in_shape !~ '^a_rq_shape_[0-9a-f]{16}$' OR nullif(in_query,'') IS NULL
       OR NOT EXISTS (SELECT FROM a_generated_register_domain_map
                      WHERE domain_name=in_shape AND access_oid IS NULL) THEN
        RAISE EXCEPTION 'Unexpected accounting read scope';
    END IF;
    EXECUTE format('CREATE FUNCTION %I.%I(input_args text[]) RETURNS jsonb
        LANGUAGE sql STABLE SECURITY INVOKER BEGIN ATOMIC SELECT to_jsonb((%s)); END;',current_schema(),fn,in_query);
    target := format('%I.%I(text[])',current_schema(),fn)::regprocedure;
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC',target);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO r1_runtime',target);
    UPDATE a_generated_register_domain_map SET access_oid=target WHERE domain_name=in_shape;
END;
$$;
REVOKE ALL ON PROCEDURE a_accounting_define_scope(text,text) FROM PUBLIC,r1_runtime;

-- Both reads use the same statement snapshot. Only r1_runtime is subject to RLS.
DROP FUNCTION IF EXISTS a_accounting_visible_scope(text,text[]);
CREATE OR REPLACE FUNCTION a_accounting_visible_groups(in_name text, in_args text[]) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER AS $$
DECLARE
    n jsonb;
BEGIN
    IF in_name !~ '^a_acc_scope_[0-9a-f]{16}$' THEN RAISE insufficient_privilege; END IF;
    EXECUTE format('SELECT to_jsonb(%I($1))',in_name) INTO STRICT n USING in_args;
    RETURN n;
END;
$$;
DO $install$
BEGIN
    EXECUTE format('ALTER FUNCTION a_accounting_visible_groups(text,text[]) SET search_path = pg_catalog,%I,pg_temp',current_schema());
    EXECUTE format('GRANT CREATE ON SCHEMA %I TO r1_runtime', current_schema());
    ALTER FUNCTION a_accounting_visible_groups(text,text[]) OWNER TO r1_runtime;
    EXECUTE format('REVOKE CREATE ON SCHEMA %I FROM r1_runtime', current_schema());
END;
$install$;
REVOKE ALL ON FUNCTION a_accounting_visible_groups(text,text[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION a_accounting_visible_groups(text,text[]) TO CURRENT_USER;

CREATE OR REPLACE FUNCTION a_accounting_require_scope(in_shape text, in_args text[]) RETURNS void
LANGUAGE plpgsql STABLE SECURITY DEFINER AS $$
DECLARE
    target record;
    all_rows jsonb;
    visible_rows jsonb;
BEGIN
    SELECT p.proname, n.nspname INTO STRICT target
    FROM a_generated_register_domain_map m
    JOIN pg_proc p ON p.oid=m.access_oid
    JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE m.domain_name=in_shape AND p.proname='a_acc_scope_' || right(in_shape,16)
      AND p.pronamespace=(SELECT relnamespace FROM pg_class WHERE oid='a_generated_register_domain_map'::regclass)
      AND p.proowner=current_user::regrole AND p.prosqlbody IS NOT NULL
      AND NOT p.prosecdef AND NOT p.proretset AND p.provolatile='s'
      AND p.prorettype IN ('bigint'::regtype,'jsonb'::regtype) AND p.pronargs=1 AND p.proargtypes[0]='text[]'::regtype;
    visible_rows := a_accounting_visible_groups(target.proname,in_args);
    EXECUTE format('SELECT to_jsonb(%I.%I($1))',target.nspname,target.proname) INTO STRICT all_rows USING in_args;
    IF visible_rows IS NOT NULL AND all_rows=visible_rows THEN RETURN; END IF;
    RAISE insufficient_privilege;
EXCEPTION WHEN OTHERS THEN
    -- Do not disclose hidden keys, counts or errors raised on invisible data.
    RAISE EXCEPTION 'Accounting register access denied' USING ERRCODE='42501';
END;
$$;
DO $install$
BEGIN
    EXECUTE format('ALTER FUNCTION a_accounting_require_scope(text,text[]) SET search_path = pg_catalog,%I,pg_temp',current_schema());
END;
$install$;
REVOKE ALL ON FUNCTION a_accounting_require_scope(text,text[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION a_accounting_require_scope(text,text[]) TO r1_runtime;

CREATE TABLE IF NOT EXISTS a_accounting_policy_projection (
    register_type_id text NOT NULL,
    aux_rel name NOT NULL,
    policy_name name NOT NULL,
    PRIMARY KEY (register_type_id, aux_rel, policy_name)
);
REVOKE ALL ON TABLE a_accounting_policy_projection FROM PUBLIC, r1_runtime;

CREATE TABLE IF NOT EXISTS a_accounting_policy_eligibility (
    register_type_id text NOT NULL,
    register_oid oid NOT NULL,
    aux_oid oid NOT NULL,
    rel_kind text NOT NULL,
    eligible boolean NOT NULL,
    main_rls boolean NOT NULL,
    main_force_rls boolean NOT NULL,
    aux_rls boolean NOT NULL,
    aux_force_rls boolean NOT NULL,
    main_policy_digest text NOT NULL,
    aux_policy_digest text NOT NULL,
    dep_func_oids oid[] NOT NULL DEFAULT '{}',
    dep_func_sig text NOT NULL DEFAULT '',
    PRIMARY KEY (register_oid, aux_oid)
);
REVOKE ALL ON TABLE a_accounting_policy_eligibility FROM PUBLIC, r1_runtime;

CREATE TABLE IF NOT EXISTS a_accounting_coa_policy_projection (
    coa_type_id text NOT NULL,
    target_table name NOT NULL,
    policy_name name NOT NULL,
    PRIMARY KEY (coa_type_id, target_table, policy_name)
);
REVOKE ALL ON TABLE a_accounting_coa_policy_projection FROM PUBLIC, r1_runtime;

-- Small scalar helpers callable inside BEGIN ATOMIC compiled queries.

CREATE OR REPLACE FUNCTION a_accounting_empty_uuid(in_type_id text) RETURNS uuid
LANGUAGE sql IMMUTABLE STRICT AS $$
    SELECT (repeat('0', 28) || right(in_type_id, 4))::uuid;
$$;
REVOKE ALL ON FUNCTION a_accounting_empty_uuid(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION a_accounting_empty_uuid(text) TO r1_runtime;

CREATE OR REPLACE FUNCTION a_accounting_is_empty_ref(in_ref uuid) RETURNS boolean
LANGUAGE sql IMMUTABLE AS $$
    SELECT in_ref IS NULL OR in_ref <= '00000000-0000-0000-0000-00000000ffff'::uuid;
$$;
REVOKE ALL ON FUNCTION a_accounting_is_empty_ref(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION a_accounting_is_empty_ref(uuid) TO r1_runtime;

-- Internal server calls run as the schema owner. Evaluate the previous
-- recorder set and the account cards under the calling identity. The caller
-- compares counts within the same statement snapshot and reports no keys.
CREATE OR REPLACE FUNCTION a_accounting_visible_count(
    actor a_ctx, register_id text, recorder uuid, cards uuid[]
) RETURNS bigint LANGUAGE plpgsql STABLE SECURITY DEFINER
AS $$
DECLARE
    reg a_accounting_register_binding%ROWTYPE;
    visible bigint;
    prev_current text := current_setting('r1.current_user_ref', true);
    prev_real text := current_setting('r1.real_user_ref', true);
BEGIN
    BEGIN
        SELECT * INTO STRICT reg FROM a_accounting_register_binding WHERE type_id=register_id;
        PERFORM set_config('r1.current_user_ref', coalesce(actor.current_user_ref::text,''), true);
        PERFORM set_config('r1.real_user_ref', coalesce(actor.real_user_ref::text,''), true);
        IF cards IS NULL THEN
            EXECUTE format('SELECT count(r.*) FROM %I.%I r WHERE r."recorder$"=$1',current_schema(),reg.table_name)
                INTO visible USING recorder;
        ELSE
            SELECT count(*) INTO visible FROM a_accounting_account_meta m
             WHERE m.coa_type_id=reg.coa_type_id AND m.account_ref=ANY(cards);
        END IF;
    EXCEPTION WHEN insufficient_privilege THEN
        RAISE EXCEPTION 'Accounting register access denied' USING ERRCODE='42501';
    END;
    PERFORM set_config('r1.current_user_ref', coalesce(prev_current,''), true);
    PERFORM set_config('r1.real_user_ref', coalesce(prev_real,''), true);
    RETURN visible;
END;
$$;
DO $install$
BEGIN
    EXECUTE format('ALTER FUNCTION a_accounting_visible_count(a_ctx,text,uuid,uuid[]) SET search_path = %I,pg_catalog,pg_temp',current_schema());
    EXECUTE format('GRANT CREATE ON SCHEMA %I TO r1_runtime', current_schema());
    ALTER FUNCTION a_accounting_visible_count(a_ctx,text,uuid,uuid[]) OWNER TO r1_runtime;
    EXECUTE format('REVOKE CREATE ON SCHEMA %I FROM r1_runtime', current_schema());
END;
$install$;
REVOKE ALL ON FUNCTION a_accounting_visible_count(a_ctx,text,uuid,uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION a_accounting_visible_count(a_ctx,text,uuid,uuid[]) TO CURRENT_USER;

-- Only existing accounts count as cards. A missing reference in a load is
-- handled by the regular accounting value checks, not confused with RLS.
CREATE OR REPLACE FUNCTION a_accounting_check_accounts(actor a_ctx, register_id text, candidates anyarray)
RETURNS void LANGUAGE plpgsql STABLE AS $$
DECLARE
    reg a_accounting_register_binding%ROWTYPE;
    columns_sql text;
    ids uuid[];
BEGIN
    SELECT * INTO STRICT reg FROM a_accounting_register_binding WHERE type_id=register_id;
    columns_sql := CASE WHEN reg.correspondence THEN 'r."account_dr$"::uuid, r."account_cr$"::uuid'
                        ELSE 'r."account$"::uuid' END;
    EXECUTE format('SELECT array_agg(m.account_ref)
        FROM a_accounting_account_meta m
        WHERE m.coa_type_id=$1 AND m.account_ref IN (
            SELECT unnest(ARRAY[%s]) FROM %s r)', columns_sql,'unnest($2)')
        INTO ids USING reg.coa_type_id,candidates;
    IF ids IS NOT NULL AND a_accounting_visible_count(actor,register_id,NULL,ids) IS DISTINCT FROM cardinality(ids) THEN
        RAISE EXCEPTION 'Account access denied' USING ERRCODE='42501';
    END IF;
END;
$$;
REVOKE ALL ON FUNCTION a_accounting_check_accounts(a_ctx,text,anyarray) FROM PUBLIC,r1_runtime;

-- Dereferencing an account is a separate read. Passing a reference through
-- a query (or comparing it) does not read attributes of the chart.
CREATE OR REPLACE FUNCTION a_accounting_read_account(in_ref uuid, in_allowed boolean)
RETURNS a_accounting_account_meta
LANGUAGE plpgsql STABLE SECURITY INVOKER AS $$
DECLARE
    item a_accounting_account_meta;
BEGIN
    IF a_accounting_is_empty_ref(in_ref) THEN RETURN NULL; END IF;
    SELECT * INTO item FROM a_accounting_account_meta
     WHERE coa_type_id='1'||right(in_ref::text,4) AND account_ref=in_ref;
    IF NOT FOUND AND in_allowed IS NOT TRUE THEN
        RAISE EXCEPTION 'Account access denied' USING ERRCODE='42501';
    END IF;
    RETURN item;
END;
$$;
REVOKE ALL ON FUNCTION a_accounting_read_account(uuid,boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION a_accounting_read_account(uuid,boolean) TO r1_runtime;

CREATE OR REPLACE FUNCTION a_coa_code_matches_mask(in_code text, in_mask text) RETURNS boolean
LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE
    code_len integer := coalesce(char_length(in_code), 0);
    mask_len integer := coalesce(char_length(in_mask), 0);
    i integer;
    ch text;
    m text;
BEGIN
    IF mask_len = 0 THEN RETURN true; END IF;
    IF code_len = 0 OR code_len > mask_len THEN RETURN false; END IF;
    FOR i IN 1..code_len LOOP
        ch := substr(in_code, i, 1);
        m := substr(in_mask, i, 1);
        IF m = '@' THEN
            IF ch !~ '^[[:alnum:]]$' THEN RETURN false; END IF;
        ELSIF m = '#' THEN
            IF ch !~ '^[0-9]$' THEN RETURN false; END IF;
        ELSIF ch <> m THEN
            RETURN false;
        END IF;
    END LOOP;
    IF code_len < mask_len THEN
        m := substr(in_mask, code_len, 1);
        IF m <> '@' AND m <> '#' THEN RETURN false; END IF;
    END IF;
    RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION a_coa_code_matches_mask(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION a_coa_code_matches_mask(text, text) TO r1_runtime;

CREATE OR REPLACE FUNCTION a_accounting_account_tree(in_coa_type_id text, in_roots uuid[])
RETURNS TABLE (account_ref uuid)
LANGUAGE sql STABLE AS $$
    WITH RECURSIVE tree AS (
        SELECT m.account_ref
          FROM a_accounting_account_meta m
         WHERE m.coa_type_id = in_coa_type_id
           AND m.account_ref = ANY(in_roots)
        UNION
        SELECT c.account_ref
          FROM a_accounting_account_meta c
          JOIN tree t ON c.parent_ref = t.account_ref
         WHERE c.coa_type_id = in_coa_type_id
    )
    SELECT tree.account_ref FROM tree;
$$;
REVOKE ALL ON FUNCTION a_accounting_account_tree(text, uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION a_accounting_account_tree(text, uuid[]) TO r1_runtime;

CREATE OR REPLACE FUNCTION a_accounting_aux_policy_projectable(in_register_oid oid, in_aux_oid oid)
RETURNS boolean
LANGUAGE plpgsql STABLE PARALLEL RESTRICTED AS $$
DECLARE
    main_rls boolean;
    reg_info record;
    dim jsonb;
    allowed_cols text[] := '{}';
BEGIN
    SELECT relrowsecurity INTO main_rls FROM pg_catalog.pg_class WHERE oid = in_register_oid;
    IF main_rls IS NOT TRUE THEN
        RETURN true;
    END IF;
    -- Missing QUAL on a SELECT/ALL policy cannot establish a projected totals policy.
    IF EXISTS (
        SELECT 1 FROM pg_catalog.pg_policy
         WHERE polrelid = in_register_oid AND polcmd IN ('r', '*') AND polqual IS NULL
    ) THEN
        RETURN false;
    END IF;
    -- Build explicit allowlist of invariant columns shared between the main table and this auxiliary relation.
    -- Never allow period$, resources (field_typ = 'r'), or any accounting_flag-masked dimension (NULL on aux vs empty on main).
    SELECT b.type_id, b.correspondence, b.dimensions, ar.rel_kind
      INTO reg_info
      FROM a_type_map tm
      JOIN pg_catalog.pg_class c_main ON c_main.oid = tm.class_oid
      JOIN a_accounting_register_binding b ON b.type_id = tm.id
      JOIN a_accounting_aux_relation ar ON ar.register_type_id = tm.id
      JOIN pg_catalog.pg_class c_aux ON c_aux.relnamespace = c_main.relnamespace AND c_aux.relname = ar.rel_name
     WHERE tm.class_oid = in_register_oid AND c_aux.oid = in_aux_oid
       AND tm.id ~ '^1[0-9a-f]{4}$' AND tm.t_typ = 't' AND tm.typ = 'md_accounting_register'
       AND ar.rel_kind <> 'ed';
    IF NOT FOUND THEN
        RETURN false;
    END IF;

    IF reg_info.rel_kind ~ '^at[0-9]+$' THEN
        IF NOT reg_info.correspondence THEN
            allowed_cols := allowed_cols || 'account$'::text;
        END IF;
        FOR dim IN SELECT value FROM jsonb_array_elements(reg_info.dimensions) LOOP
            IF (NOT reg_info.correspondence OR (dim->>'balance')::boolean)
               AND NULLIF(dim->>'accounting_flag', '') IS NULL
               AND EXISTS (
                   SELECT 1 FROM a_type_field_map f
                    WHERE f.owner_id = reg_info.type_id AND f.field_name = (dim->>'col') AND f.field_typ = 'd'
               ) THEN
                allowed_cols := allowed_cols || (dim->>'col');
            END IF;
        END LOOP;
    ELSIF reg_info.rel_kind = 'ct' AND reg_info.correspondence THEN
        allowed_cols := ARRAY['account_dr$', 'account_cr$'];
        FOR dim IN SELECT value FROM jsonb_array_elements(reg_info.dimensions) LOOP
            IF NULLIF(dim->>'accounting_flag', '') IS NOT NULL THEN
                CONTINUE;
            END IF;
            IF (dim->>'balance')::boolean THEN
                IF EXISTS (
                    SELECT 1 FROM a_type_field_map f
                     WHERE f.owner_id = reg_info.type_id AND f.field_name = (dim->>'col') AND f.field_typ = 'd'
                ) THEN
                    allowed_cols := allowed_cols || (dim->>'col');
                END IF;
            ELSE
                IF EXISTS (
                    SELECT 1 FROM a_type_field_map f
                     WHERE f.owner_id = reg_info.type_id AND f.field_name = (dim->>'dr_col') AND f.field_typ IN ('d', 'a')
                ) THEN
                    allowed_cols := allowed_cols || (dim->>'dr_col');
                END IF;
                IF EXISTS (
                    SELECT 1 FROM a_type_field_map f
                     WHERE f.owner_id = reg_info.type_id AND f.field_name = (dim->>'cr_col') AND f.field_typ IN ('d', 'a')
                ) THEN
                    allowed_cols := allowed_cols || (dim->>'cr_col');
                END IF;
            END IF;
        END LOOP;
    ELSE
        RETURN false;
    END IF;

    -- Every referenced column of the main register table must be in the explicit allowlist and exist on aux with identical type.
    IF EXISTS (
        SELECT 1
          FROM pg_catalog.pg_policy p
          JOIN pg_catalog.pg_depend d ON d.classid = 'pg_policy'::regclass AND d.objid = p.oid
          LEFT JOIN pg_catalog.pg_attribute ma
            ON ma.attrelid = in_register_oid AND ma.attnum = d.refobjsubid AND ma.attnum > 0 AND NOT ma.attisdropped
          LEFT JOIN pg_catalog.pg_attribute aa
            ON aa.attrelid = in_aux_oid AND aa.attname = ma.attname AND aa.attnum > 0 AND NOT aa.attisdropped
         WHERE p.polrelid = in_register_oid AND p.polcmd IN ('r', '*')
           AND d.refclassid = 'pg_class'::regclass AND d.refobjid = in_register_oid AND d.deptype = 'n'
           AND (
               d.refobjsubid <= 0
               OR ma.attnum IS NULL
               OR aa.attnum IS NULL
               OR aa.atttypid IS DISTINCT FROM ma.atttypid
               OR NOT (ma.attname::text = ANY(allowed_cols))
           )
    ) THEN
        RETURN false;
    END IF;
    -- Volatile functions cannot be proven invariant over aggregated rows.
    IF EXISTS (
        SELECT 1 FROM pg_catalog.pg_proc fn
         WHERE fn.provolatile = 'v' AND fn.oid = ANY(ARRAY(
             SELECT ids[1]::oid
               FROM pg_catalog.pg_policy p
              CROSS JOIN LATERAL regexp_matches(p.polqual::text, ':(?:funcid|opfuncid) ([0-9]+)', 'g') ids
              WHERE p.polrelid = in_register_oid AND p.polcmd IN ('r', '*')
         ))
    ) THEN
        RETURN false;
    END IF;
    RETURN true;
END;
$$;

CREATE OR REPLACE FUNCTION a_accounting_totals_eligible_full(in_register_oid oid, in_aux_oid oid)
RETURNS boolean
LANGUAGE plpgsql STABLE PARALLEL RESTRICTED AS $$
DECLARE
    main_cls record;
    aux_cls record;
BEGIN
    SELECT relrowsecurity, relforcerowsecurity, relnamespace INTO main_cls FROM pg_catalog.pg_class WHERE oid = in_register_oid;
    SELECT relrowsecurity, relforcerowsecurity, relnamespace INTO aux_cls FROM pg_catalog.pg_class WHERE oid = in_aux_oid;
    IF main_cls.relrowsecurity IS NULL OR aux_cls.relrowsecurity IS NULL
       OR main_cls.relnamespace IS DISTINCT FROM aux_cls.relnamespace THEN
        RETURN false;
    END IF;
    IF NOT EXISTS (
        SELECT 1
          FROM a_type_map main
          JOIN a_accounting_aux_relation ar ON ar.register_type_id = main.id
          JOIN pg_catalog.pg_class c_aux ON c_aux.relnamespace = main_cls.relnamespace AND c_aux.relname = ar.rel_name
         WHERE main.class_oid = in_register_oid AND c_aux.oid = in_aux_oid
           AND main.id ~ '^1[0-9a-f]{4}$' AND main.t_typ = 't' AND main.typ = 'md_accounting_register'
           AND ar.rel_kind <> 'ed'
    ) THEN
        RETURN false;
    END IF;
    IF NOT main_cls.relrowsecurity THEN
        RETURN aux_cls.relrowsecurity
           AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_policy WHERE polrelid = in_register_oid AND polcmd IN ('r', '*'))
           AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_policy WHERE polrelid = in_aux_oid AND polname <> 'a_acc_scope_valid');
    END IF;
    IF NOT aux_cls.relrowsecurity
       OR main_cls.relforcerowsecurity IS DISTINCT FROM aux_cls.relforcerowsecurity
       OR NOT a_accounting_aux_policy_projectable(in_register_oid, in_aux_oid) THEN
        RETURN false;
    END IF;
    IF EXISTS (
        SELECT 1
          FROM (SELECT * FROM pg_catalog.pg_policy WHERE polrelid = in_register_oid AND polcmd IN ('r', '*')) p
          FULL JOIN (SELECT * FROM pg_catalog.pg_policy WHERE polrelid = in_aux_oid AND polname <> 'a_acc_scope_valid') t
            ON t.polname = 'a_acc_rls_' || md5(p.polname)
         WHERE p.oid IS NULL OR t.oid IS NULL
            OR p.polroles IS DISTINCT FROM t.polroles
            OR p.polpermissive IS DISTINCT FROM t.polpermissive
            OR t.polcmd <> 'r'
            OR p.polqual IS NULL OR t.polqual IS NULL
            OR pg_get_expr(p.polqual, p.polrelid) IS DISTINCT FROM pg_get_expr(t.polqual, t.polrelid)
    ) THEN
        RETURN false;
    END IF;
    RETURN true;
END;
$$;

-- A changed function body can leave its OID and volatility intact. Include
-- the executable definition, its bound function dependencies and the binding
-- used to project columns, even when publication did not change any DDL.
CREATE OR REPLACE FUNCTION a_accounting_policy_signature(in_type_id text, in_functions oid[])
RETURNS text LANGUAGE plpgsql STABLE AS $$
DECLARE
    signature text;
BEGIN
    WITH RECURSIVE linked(oid) AS (
        SELECT unnest(in_functions)
        UNION
        SELECT d.refobjid FROM linked f JOIN pg_catalog.pg_depend d ON d.classid='pg_proc'::regclass
          AND d.objid=f.oid AND d.refclassid='pg_proc'::regclass
    )
    SELECT md5(jsonb_build_array(b, l.layout, (
        SELECT jsonb_agg(jsonb_build_array(linked.oid, f.proowner, f.prolang, f.provolatile, f.prosecdef,
            f.proleakproof, f.proisstrict, f.proconfig, f.prosrc, f.probin, f.prosqlbody::text) ORDER BY linked.oid)
        FROM linked LEFT JOIN pg_catalog.pg_proc f ON f.oid=linked.oid
    ))::text) INTO signature
    FROM a_accounting_register_binding b JOIN a_accounting_published_layout l ON l.type_id=b.type_id
    WHERE b.type_id=in_type_id;
    RETURN signature;
END;
$$;
REVOKE ALL ON FUNCTION a_accounting_policy_signature(text,oid[]) FROM PUBLIC, r1_runtime;

CREATE OR REPLACE FUNCTION a_accounting_totals_eligible(in_register_oid oid, in_aux_oid oid)
RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER PARALLEL RESTRICTED AS $$
DECLARE
    cached_eligible boolean;
BEGIN
    SELECT p.eligible
      INTO cached_eligible
      FROM a_accounting_policy_eligibility p
      JOIN pg_catalog.pg_class main_rel
        ON main_rel.oid = p.register_oid
       AND main_rel.relrowsecurity = p.main_rls
       AND main_rel.relforcerowsecurity = p.main_force_rls
      JOIN pg_catalog.pg_class aux_rel
        ON aux_rel.oid = p.aux_oid
       AND aux_rel.relrowsecurity = p.aux_rls
       AND aux_rel.relforcerowsecurity = p.aux_force_rls
     WHERE p.register_oid = in_register_oid
       AND p.aux_oid = in_aux_oid
       AND p.main_policy_digest = coalesce((
           SELECT md5(string_agg(
               format('%s|%L|%s|%s|%s|%L', pol.oid, pol.polname, pol.polcmd, pol.polpermissive,
                   coalesce(array_to_string(pol.polroles::oid[], ','), ''), pol.polqual::text),
               E'\n' ORDER BY pol.polname, pol.oid
           ))
             FROM pg_catalog.pg_policy pol
            WHERE pol.polrelid = p.register_oid AND pol.polcmd IN ('r', '*')
       ), '')
       AND p.aux_policy_digest = coalesce((
           SELECT md5(string_agg(
               format('%s|%L|%s|%s|%s|%L', pol.oid, pol.polname, pol.polcmd, pol.polpermissive,
                   coalesce(array_to_string(pol.polroles::oid[], ','), ''), pol.polqual::text),
               E'\n' ORDER BY pol.polname, pol.oid
           ))
             FROM pg_catalog.pg_policy pol
            WHERE pol.polrelid = p.aux_oid
       ), '')
       AND p.dep_func_sig = a_accounting_policy_signature(p.register_type_id,p.dep_func_oids);
    -- Never promote a stale or missing projection on the strength of a partial match.
    RETURN coalesce(cached_eligible, false);
END;
$$;
DO $path$ BEGIN
    EXECUTE format('ALTER FUNCTION %1$I.a_accounting_totals_eligible(oid, oid) SET search_path = pg_catalog, %1$I, pg_temp', current_schema());
END $path$;

-- This gate applies even to a direct SELECT on AT/CT. The copied policy is
-- valid only for the exact main and auxiliary policies recorded at publication.
CREATE OR REPLACE FUNCTION a_accounting_can_read_totals(in_register oid, in_aux oid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER PARALLEL RESTRICTED
    RETURN has_table_privilege('r1_runtime',in_register,'SELECT')
       AND a_accounting_totals_eligible(in_register, in_aux);
DO $path$ BEGIN
    EXECUTE format('ALTER FUNCTION a_accounting_can_read_totals(oid,oid) SET search_path = pg_catalog, %I, pg_temp', current_schema());
END $path$;
REVOKE ALL ON FUNCTION a_accounting_can_read_totals(oid,oid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION a_accounting_can_read_totals(oid,oid) TO r1_runtime;

CREATE OR REPLACE FUNCTION a_accounting_totals_eligible_scope(in_type_id text, in_aux_scope text)
RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER PARALLEL RESTRICTED AS $$
DECLARE
    main_oid oid;
    main_ns oid;
    v_main_rls boolean;
    v_main_force boolean;
    v_main_digest text;
    v_dep_oids oid[];
    v_live_dep_sig text;
    v_total integer;
    v_cached integer;
    v_cached_eligible boolean;
BEGIN
    IF in_aux_scope NOT IN ('at0', 'at_ext', 'at', 'ct') THEN
        RETURN false;
    END IF;
    SELECT tm.class_oid, c_main.relnamespace, c_main.relrowsecurity, c_main.relforcerowsecurity
      INTO main_oid, main_ns, v_main_rls, v_main_force
      FROM a_type_map tm
      JOIN pg_catalog.pg_class c_main ON c_main.oid = tm.class_oid
     WHERE tm.id = in_type_id AND tm.t_typ = 't' AND tm.typ = 'md_accounting_register';
    IF NOT FOUND OR NOT has_table_privilege('r1_runtime',main_oid,'SELECT') THEN
        RETURN false;
    END IF;

    -- Compute main-table policy digest and function and metadata signature ONCE per plan call.
    SELECT coalesce(md5(string_agg(
        format('%s|%L|%s|%s|%s|%L', pol.oid, pol.polname, pol.polcmd, pol.polpermissive,
            coalesce(array_to_string(pol.polroles::oid[], ','), ''), pol.polqual::text),
        E'\n' ORDER BY pol.polname, pol.oid
    )), '')
      INTO v_main_digest
      FROM pg_catalog.pg_policy pol
     WHERE pol.polrelid = main_oid AND pol.polcmd IN ('r', '*');

    SELECT p.dep_func_oids
      INTO v_dep_oids
      FROM a_accounting_policy_eligibility p
     WHERE p.register_oid = main_oid
     LIMIT 1;

    IF v_dep_oids IS NOT NULL THEN
        v_live_dep_sig := a_accounting_policy_signature(in_type_id,v_dep_oids);

        SELECT count(*)::integer,
               count(matched.aux_oid)::integer,
               bool_and(matched.eligible)
          INTO v_total, v_cached, v_cached_eligible
          FROM a_accounting_aux_relation ar
          LEFT JOIN pg_catalog.pg_class c_aux
            ON c_aux.relnamespace = main_ns AND c_aux.relname = ar.rel_name
          LEFT JOIN LATERAL (
              SELECT p.aux_oid, p.eligible
                FROM a_accounting_policy_eligibility p
               WHERE p.register_oid = main_oid
                 AND p.aux_oid = c_aux.oid
                 AND p.main_rls = v_main_rls
                 AND p.main_force_rls = v_main_force
                 AND p.aux_rls = c_aux.relrowsecurity
                 AND p.aux_force_rls = c_aux.relforcerowsecurity
                 AND p.main_policy_digest = v_main_digest
                 AND p.dep_func_oids = v_dep_oids
                 AND p.dep_func_sig = v_live_dep_sig
                 AND p.aux_policy_digest = coalesce((
                     SELECT md5(string_agg(
                         format('%s|%L|%s|%s|%s|%L', pol.oid, pol.polname, pol.polcmd, pol.polpermissive,
                             coalesce(array_to_string(pol.polroles::oid[], ','), ''), pol.polqual::text),
                         E'\n' ORDER BY pol.polname, pol.oid
                     ))
                       FROM pg_catalog.pg_policy pol
                      WHERE pol.polrelid = c_aux.oid
                 ), '')
          ) matched ON true
         WHERE ar.register_type_id = in_type_id
           AND (
               (in_aux_scope = 'at0' AND ar.rel_kind = 'at0')
               OR (in_aux_scope = 'at_ext' AND ar.rel_kind ~ '^at[1-9][0-9]*$')
               OR (in_aux_scope = 'at' AND ar.rel_kind ~ '^at[0-9]+$')
               OR (in_aux_scope = 'ct' AND ar.rel_kind = 'ct')
           );

        IF coalesce(v_total, 0) = 0 THEN
            RETURN false;
        END IF;
        IF v_cached = v_total THEN
            RETURN coalesce(v_cached_eligible, false);
        END IF;
    END IF;

    RETURN false;
END;
$$;
DO $path$ BEGIN
    EXECUTE format('ALTER FUNCTION %1$I.a_accounting_totals_eligible_scope(text, text) SET search_path = pg_catalog, %1$I, pg_temp', current_schema());
END $path$;
REVOKE ALL ON FUNCTION a_accounting_aux_policy_projectable(oid, oid), a_accounting_totals_eligible_full(oid, oid), a_accounting_totals_eligible(oid, oid), a_accounting_totals_eligible_scope(text, text) FROM PUBLIC, r1_runtime;
GRANT EXECUTE ON FUNCTION a_accounting_aux_policy_projectable(oid, oid), a_accounting_totals_eligible_full(oid, oid), a_accounting_totals_eligible(oid, oid), a_accounting_totals_eligible_scope(text, text) TO CURRENT_USER;

-- Unlike Turnovers, these operations validate the interval before reading.
-- Within a timestamp, the adjustment and recorder restrict the rows only.
CREATE OR REPLACE FUNCTION a_accounting_check_interval(
    in_begin timestamp, in_end timestamp, in_plain_start boolean, in_open_end boolean
) RETURNS void LANGUAGE plpgsql IMMUTABLE PARALLEL SAFE AS $$
BEGIN
    IF in_begin > in_end OR (in_begin = in_end AND in_plain_start AND in_open_end) THEN
        RAISE EXCEPTION 'Invalid accounting period: start exceeds end' USING ERRCODE = '22023';
    END IF;
END;
$$;
REVOKE ALL ON FUNCTION a_accounting_check_interval(timestamp,timestamp,boolean,boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION a_accounting_check_interval(timestamp,timestamp,boolean,boolean) TO r1_runtime;

-- Validate the argument even when the projection does not use it.
-- An omitted list uses the account's own positions. An explicit empty list
-- has no available positions. Repeating a kind is allowed.
CREATE OR REPLACE FUNCTION a_accounting_check_ext_kinds(
    in_kinds uuid[], in_limit integer, in_positions integer[], in_field text
) RETURNS void LANGUAGE plpgsql IMMUTABLE PARALLEL SAFE AS $$
DECLARE
    n integer := cardinality(in_kinds);
    i integer;
BEGIN
    IF in_kinds IS NULL THEN RETURN; END IF;
    IF n > in_limit OR array_ndims(in_kinds) > 1 OR array_lower(in_kinds, 1) <> 1
       OR EXISTS (SELECT FROM unnest(in_kinds) AS k(kind) WHERE k.kind IS NULL) THEN
        RAISE EXCEPTION 'Invalid extra dimension types parameter value';
    END IF;
    FOREACH i IN ARRAY in_positions LOOP
        IF i > n THEN RAISE EXCEPTION 'Field not found (%)', in_field || i; END IF;
    END LOOP;
END;
$$;
REVOKE ALL ON FUNCTION a_accounting_check_ext_kinds(uuid[],integer,integer[],text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION a_accounting_check_ext_kinds(uuid[],integer,integer[],text) TO r1_runtime;

CREATE OR REPLACE FUNCTION a_accounting_require_totals_enabled(in_type_id text) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER AS $$
DECLARE
    reg_oid oid;
    enabled boolean;
BEGIN
    SELECT m.class_oid INTO reg_oid
      FROM a_type_map m
     WHERE m.id = in_type_id AND m.t_typ = 't' AND m.typ = 'md_accounting_register';
    IF reg_oid IS NULL THEN
        RAISE EXCEPTION 'Accounting register % is unavailable', in_type_id;
    END IF;
    IF (current_setting('role') = 'r1_runtime' OR session_user = 'r1_runtime')
       AND NOT has_table_privilege('r1_runtime', reg_oid, 'SELECT') THEN
        RAISE EXCEPTION 'Register is unavailable' USING ERRCODE = 'insufficient_privilege';
    END IF;
    SELECT o.use_totals INTO enabled FROM a_accounting_register_options o WHERE o.type_id = in_type_id;
    IF enabled IS NOT TRUE THEN
        RAISE EXCEPTION 'Use of totals disabled';
    END IF;
    RETURN true;
END;
$$;
DO $path$ BEGIN
    EXECUTE format('ALTER FUNCTION %1$I.a_accounting_require_totals_enabled(text) SET search_path = pg_catalog, %1$I, pg_temp', current_schema());
END $path$;
REVOKE ALL ON FUNCTION a_accounting_require_totals_enabled(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION a_accounting_require_totals_enabled(text) TO r1_runtime;

-- Returns the nearest calculated balance anchor and residual movement half-open/inclusive bounds.
-- delta_sign = -1 means anchor is AFTER target point (subtract movements in [target, anchor));
-- delta_sign = +1 means anchor is BEFORE target point (add movements in [anchor, target)).
-- Fails closed to direct main-table scan (anchor_period = NULL, use_delta = true) if RLS policies are non-projectable or drifted.
DROP FUNCTION IF EXISTS a_accounting_balance_plan(text, timestamp without time zone, integer, uuid, boolean) CASCADE;
CREATE OR REPLACE FUNCTION a_accounting_balance_plan(
    in_type_id text,
    in_period timestamp without time zone,
    in_period_adjustment integer DEFAULT NULL,
    in_recorder uuid DEFAULT NULL,
    in_inclusive boolean DEFAULT false,
    in_aux_scope text DEFAULT 'at'
) RETURNS TABLE (
    anchor_period timestamp without time zone,
    delta_sign smallint,
    use_delta boolean,
    low_period timestamp without time zone,
    low_adj integer,
    low_recorder uuid,
    low_inclusive boolean,
    high_period timestamp without time zone,
    high_adj integer,
    high_recorder uuid,
    high_inclusive boolean
) LANGUAGE plpgsql STABLE SECURITY DEFINER ROWS 1 AS $$
DECLARE
    opt a_accounting_register_options%ROWTYPE;
    present_ts constant timestamp without time zone := '3999-11-01 00:00:00'::timestamp;
    floor_m timestamp without time zone;
    ceil_m timestamp without time zone;
    has_monthly boolean;
    rec_norm uuid := CASE WHEN a_accounting_is_empty_ref(in_recorder) THEN NULL::uuid ELSE in_recorder END;
    is_eligible boolean;
BEGIN
    PERFORM a_accounting_require_totals_enabled(in_type_id);
    SELECT * INTO STRICT opt FROM a_accounting_register_options WHERE type_id = in_type_id;
    has_monthly := opt.last_period > '0001-01-01 00:00:00'::timestamp;

    is_eligible := CASE WHEN opt.unfiltered_totals IS NOT NULL
        THEN coalesce(in_aux_scope, 'at') = ANY(opt.unfiltered_totals)
        ELSE a_accounting_totals_eligible_scope(in_type_id, coalesce(in_aux_scope, 'at')) END;

    IF is_eligible IS NOT TRUE THEN
        anchor_period := NULL; delta_sign := 1; use_delta := true;
        low_period := NULL; low_adj := NULL; low_recorder := NULL; low_inclusive := true;
        high_period := in_period; high_adj := in_period_adjustment; high_recorder := rec_norm;
        high_inclusive := coalesce(in_inclusive, false);
        RETURN NEXT; RETURN;
    END IF;

    IF in_period IS NULL THEN
        IF opt.actual_period THEN
            anchor_period := present_ts; delta_sign := 0; use_delta := false;
            RETURN NEXT; RETURN;
        ELSIF has_monthly THEN
            -- Present totals disabled: use last calculated month opening balance + movements from last_period onward.
            anchor_period := opt.last_period;
            delta_sign := 1; use_delta := true;
            low_period := opt.last_period;
            low_adj := NULL; low_recorder := NULL; low_inclusive := true;
            high_period := NULL; high_adj := NULL; high_recorder := NULL; high_inclusive := false;
            RETURN NEXT; RETURN;
        ELSE
            RAISE EXCEPTION 'Present totals disabled and no calculated monthly totals exist';
        END IF;
    END IF;

    floor_m := date_trunc('month', in_period);
    ceil_m := floor_m + interval '1 month';

    -- Exact month boundary with default Boundary(..., Excluding) semantics & no PointInTime filter:
    IF in_period = floor_m AND NOT coalesce(in_inclusive, false) AND in_period_adjustment IS NULL AND rec_norm IS NULL THEN
        IF has_monthly AND floor_m >= opt.min_calculated_period AND floor_m <= opt.last_period THEN
            anchor_period := floor_m; delta_sign := 0; use_delta := false;
            RETURN NEXT; RETURN;
        END IF;
    END IF;

    -- Inside calculated monthly window: choose ceil_m if stored (subtract [point..ceil_m)),
    -- else if floor_m is stored (e.g. exact month boundary or in last_period), add [floor_m..point).
    IF has_monthly THEN
        IF ceil_m >= opt.min_calculated_period AND ceil_m <= opt.last_period
           AND NOT (in_period = floor_m AND floor_m >= opt.min_calculated_period) THEN
            anchor_period := ceil_m; delta_sign := -1; use_delta := true;
            low_period := in_period; low_adj := in_period_adjustment; low_recorder := rec_norm;
            low_inclusive := NOT coalesce(in_inclusive, false);
            high_period := ceil_m; high_adj := NULL; high_recorder := NULL;
            high_inclusive := false;
            RETURN NEXT; RETURN;
        ELSIF floor_m >= opt.min_calculated_period AND floor_m <= opt.last_period THEN
            anchor_period := floor_m; delta_sign := 1; use_delta := true;
            low_period := floor_m; low_adj := NULL; low_recorder := NULL; low_inclusive := true;
            high_period := in_period; high_adj := in_period_adjustment; high_recorder := rec_norm;
            high_inclusive := coalesce(in_inclusive, false);
            RETURN NEXT; RETURN;
        ELSIF in_period < opt.min_calculated_period AND opt.min_calculated_period > '0001-01-01 00:00:00'::timestamp THEN
            anchor_period := opt.min_calculated_period; delta_sign := -1; use_delta := true;
            low_period := in_period; low_adj := in_period_adjustment; low_recorder := rec_norm;
            low_inclusive := NOT coalesce(in_inclusive, false);
            high_period := opt.min_calculated_period; high_adj := NULL; high_recorder := NULL;
            high_inclusive := false;
            RETURN NEXT; RETURN;
        END IF;
    END IF;

    IF opt.actual_period THEN
        anchor_period := present_ts; delta_sign := -1; use_delta := true;
        low_period := in_period; low_adj := in_period_adjustment; low_recorder := rec_norm;
        low_inclusive := NOT coalesce(in_inclusive, false);
        high_period := NULL; high_adj := NULL; high_recorder := NULL; high_inclusive := false;
        RETURN NEXT; RETURN;
    ELSIF has_monthly THEN
        anchor_period := opt.last_period; delta_sign := 1; use_delta := true;
        low_period := opt.last_period; low_adj := NULL; low_recorder := NULL; low_inclusive := true;
        high_period := in_period; high_adj := in_period_adjustment; high_recorder := rec_norm;
        high_inclusive := coalesce(in_inclusive, false);
        RETURN NEXT; RETURN;
    END IF;

    RAISE EXCEPTION 'Accounting totals are unavailable for requested period';
END;
$$;
DO $path$ BEGIN
    EXECUTE format('ALTER FUNCTION %1$I.a_accounting_balance_plan(text, timestamp without time zone, integer, uuid, boolean, text) SET search_path = pg_catalog, %1$I, pg_temp', current_schema());
END $path$;
REVOKE ALL ON FUNCTION a_accounting_balance_plan(text, timestamp without time zone, integer, uuid, boolean, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION a_accounting_balance_plan(text, timestamp without time zone, integer, uuid, boolean, text) TO r1_runtime;

CREATE OR REPLACE FUNCTION a_accounting_boundary_match(
    in_row_period timestamp without time zone,
    in_row_adj integer,
    in_row_rec uuid,
    in_bound_period timestamp without time zone,
    in_bound_adj integer,
    in_bound_rec uuid,
    in_inclusive boolean,
    in_is_upper boolean
) RETURNS boolean
LANGUAGE sql IMMUTABLE AS $$
    SELECT CASE
        WHEN in_bound_period IS NULL THEN true
        WHEN NOT in_is_upper THEN
            -- Lower bound: >= bound (inclusive) or > bound (exclusive)
            CASE
                WHEN NOT a_accounting_is_empty_ref(in_bound_rec) THEN
                    CASE WHEN in_inclusive THEN
                        (in_row_period, coalesce(in_row_adj, 0), in_row_rec) >= (in_bound_period, coalesce(in_bound_adj, 0), in_bound_rec)
                    ELSE
                        (in_row_period, coalesce(in_row_adj, 0), in_row_rec) > (in_bound_period, coalesce(in_bound_adj, 0), in_bound_rec)
                    END
                ELSE
                    CASE WHEN in_inclusive THEN
                        in_row_period > in_bound_period OR (in_row_period = in_bound_period AND coalesce(in_row_adj, 0) >= coalesce(in_bound_adj, 0))
                    ELSE
                        in_row_period > in_bound_period OR (in_row_period = in_bound_period AND coalesce(in_row_adj, 0) > coalesce(in_bound_adj, 0))
                    END
            END
        ELSE
            -- Upper bound: <= bound (inclusive) or < bound (exclusive)
            CASE
                WHEN NOT a_accounting_is_empty_ref(in_bound_rec) THEN
                    CASE WHEN in_inclusive THEN
                        (in_row_period, coalesce(in_row_adj, 0), in_row_rec) <= (in_bound_period, coalesce(in_bound_adj, 0), in_bound_rec)
                    ELSE
                        (in_row_period, coalesce(in_row_adj, 0), in_row_rec) < (in_bound_period, coalesce(in_bound_adj, 0), in_bound_rec)
                    END
                ELSE
                    CASE WHEN in_inclusive THEN
                        in_row_period < in_bound_period OR (in_row_period = in_bound_period AND coalesce(in_row_adj, 0) <= coalesce(in_bound_adj, 0))
                    ELSE
                        in_row_period < in_bound_period OR (in_bound_adj IS NOT NULL AND in_row_period = in_bound_period AND coalesce(in_row_adj, 0) < in_bound_adj)
                    END
            END
    END;
$$;
REVOKE ALL ON FUNCTION a_accounting_boundary_match(timestamp without time zone, integer, uuid, timestamp without time zone, integer, uuid, boolean, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION a_accounting_boundary_match(timestamp without time zone, integer, uuid, timestamp without time zone, integer, uuid, boolean, boolean) TO r1_runtime;

-- Only a trusted configuration operation can call this adapter. A read by
-- period runs with the same invoker grants and policies as list queries.
CREATE OR REPLACE PROCEDURE a_call_accounting_records(
    IN ctx a_ctx, INOUT result a_result, IN request jsonb, INOUT data jsonb
) LANGUAGE plpgsql AS $$
DECLARE
    reg a_accounting_register_binding%ROWTYPE;
    op text := request->>'mode';
    doc uuid;
    b jsonb;
    scope text := '';
    ordering text := '';
    direction text;
    adj text;
    field record;
    query_text text;
    n integer;
BEGIN
    data := '[]';
    IF result.failed THEN RETURN; END IF;
    SELECT * INTO STRICT reg FROM a_accounting_register_binding WHERE type_id=request->>'type_id';
    CALL a_set_user_context(ctx);
    IF op IN ('read','replace','append') THEN
        IF jsonb_typeof(request->'load_mode') IS DISTINCT FROM 'boolean' OR
           jsonb_typeof(request->'params') IS DISTINCT FROM 'object' OR
           jsonb_typeof(request->'rows') IS DISTINCT FROM 'array' THEN
            RAISE EXCEPTION 'Invalid accounting record request';
        END IF;
        doc := (request->>'recorder')::uuid;
        IF op='read' AND request->'rows'='[]' AND a_accounting_is_empty_ref(doc) THEN
            IF doc IS NOT NULL THEN
                EXECUTE format('SELECT $1::%I.%I',current_schema(),reg.recorder_domain) USING doc;
            END IF;
            RETURN;
        END IF;
        CALL a_call_json_register_set(ctx,result,reg.type_id,op,doc,request->'rows',data,
            request->'params',(request->>'load_mode')::boolean);
        RETURN;
    END IF;
    IF op IS DISTINCT FROM 'select' OR jsonb_typeof(request->'descending') IS DISTINCT FROM 'boolean' THEN
        RAISE EXCEPTION 'Unknown accounting record operation or order';
    END IF;
    FOR b IN SELECT value FROM jsonb_each(request) WHERE key IN ('start','end') AND value <> 'null' LOOP
        IF jsonb_typeof(b->'period') IS DISTINCT FROM 'string'
            OR jsonb_typeof(b->'inclusive') IS DISTINCT FROM 'boolean'
            OR b ? 'period_adjustment' AND (jsonb_typeof(b->'period_adjustment') <> 'number'
                OR b->>'period_adjustment' !~ '^[0-9]{1,3}$'
                OR (b->>'period_adjustment')::numeric >= power(10,reg.period_adjustment_length)) THEN
            RAISE EXCEPTION 'Invalid accounting record boundary';
        END IF;
        doc := (b->>'recorder')::uuid;
        IF doc IS NOT NULL THEN
            EXECUTE format('SELECT a_register_recorder_value($1,NULL::%I.%I,true)',current_schema(),reg.recorder_domain) USING doc;
        END IF;
    END LOOP;
    IF request->'filter' <> 'null' THEN
        SELECT * INTO field FROM a_type_field_map WHERE owner_id=reg.type_id AND field_id=request#>>'{filter,id}'
            AND field_typ IN ('a','d') AND indexing IN ('Yes','WithAdditionalOrdering');
        IF NOT FOUND OR NOT (request->'filter' ? 'value') THEN
            RAISE EXCEPTION 'Expected a single indexed accounting dimension or attribute';
        END IF;
        scope := CASE WHEN request#>'{filter,value}' = 'null'::jsonb THEN format(' AND r.%I IS NULL',field.field_name)
            ELSE format(' AND r.%I = %s',field.field_name,
                a_conf_json_value_sql('field',field.field_type_id,field.field_typ,request#>'{filter,value}')) END;
    END IF;
    direction := CASE WHEN (request->>'descending')::boolean THEN ' DESC' ELSE ' ASC' END;
    IF request->>'order' IS NOT NULL THEN
        SELECT * INTO field FROM a_type_field_map WHERE owner_id=reg.type_id AND field_id=request->>'order'
            AND field_typ IN ('a','d') AND indexing IN ('Yes','WithAdditionalOrdering')
            AND field_type_typ IN ('md_string','md_number','md_boolean','md_temporal');
        IF NOT FOUND THEN RAISE EXCEPTION 'Expected an indexed base field for accounting order'; END IF;
        ordering := quote_ident(field.field_name);
    END IF;
    adj := CASE WHEN reg.period_adjustment_length>0 THEN 'r."period_adjustment$"' ELSE '0::integer' END;
    ordering := concat_ws(direction||',',nullif(ordering,''),'r."period$"',
        nullif(adj,'0::integer'),'r."recorder$"','r."rn$"') || direction;
    query_text := format($query$
        WITH bounds AS (
            SELECT ($2#>>'{start,period}')::timestamptz AT TIME ZONE 'UTC' lo,
                   ($2#>>'{end,period}')::timestamptz AT TIME ZONE 'UTC' hi)
        SELECT count(*)::integer,coalesce(jsonb_agg(%1$s ORDER BY %2$s),'[]'::jsonb)
          FROM %3$I.%4$I r CROSS JOIN bounds
         WHERE (lo IS NULL OR r."period$">=lo AND a_accounting_boundary_match(
                r."period$",%5$s,r."recorder$",lo,($2#>>'{start,period_adjustment}')::integer,($2#>>'{start,recorder}')::uuid,($2#>>'{start,inclusive}')::boolean,false))
           AND (hi IS NULL OR r."period$"<=hi AND a_accounting_boundary_match(
                r."period$",%5$s,r."recorder$",hi,($2#>>'{end,period_adjustment}')::integer,($2#>>'{end,recorder}')::uuid,($2#>>'{end,inclusive}')::boolean,true))
           %6$s
    $query$,a_conf_full_json_expr(reg.type_id,'r',false),ordering,current_schema(),reg.table_name,adj,scope);
    SELECT row_count, rows INTO n, data FROM a_execute_rls_list_query(query_text,NULL,current_schema()::text,request);
END;
$$;
REVOKE ALL ON PROCEDURE a_call_accounting_records(a_ctx,a_result,jsonb,jsonb) FROM PUBLIC,r1_runtime;

-- The client can supply the resolved first weekday from its regional
-- settings (ISO 1..7). Zero selects the server locale for an unbound session.
CREATE OR REPLACE FUNCTION a_accounting_week_start(in_time timestamp without time zone)
RETURNS timestamp without time zone LANGUAGE plpgsql STABLE STRICT SECURITY INVOKER AS $$
DECLARE
    first_day integer := coalesce(nullif(current_setting('typeser.first_day_of_week',true),'')::integer,0);
    region text := lower(current_setting('lc_time'));
BEGIN
    IF first_day=0 THEN
        first_day := CASE WHEN region ~ '^(en[-_]us|english_united states)([.@]|$)' THEN 7 ELSE 1 END;
    END IF;
    IF first_day NOT BETWEEN 1 AND 7 THEN RAISE EXCEPTION 'Invalid first day of week'; END IF;
    RETURN date_trunc('day',in_time) -
        ((extract(isodow FROM in_time)::integer-first_day+7)%7) * interval '1 day';
END;
$$;
REVOKE ALL ON FUNCTION a_accounting_week_start(timestamp without time zone) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION a_accounting_week_start(timestamp without time zone) TO r1_runtime;

CREATE OR REPLACE FUNCTION a_accounting_turnover_plan(
    in_type_id text,
    in_begin_period timestamp without time zone,
    in_begin_adj integer,
    in_begin_rec uuid,
    in_begin_inclusive boolean,
    in_end_period timestamp without time zone,
    in_end_adj integer,
    in_end_rec uuid,
    in_end_inclusive boolean,
    in_periodicity text DEFAULT 'none',
    in_aux_kind text DEFAULT 'at'
) RETURNS TABLE (
    at_from timestamp without time zone,
    at_to_excl timestamp without time zone,
    head_active boolean,
    head_to_excl timestamp without time zone,
    tail_active boolean,
    tail_from timestamp without time zone
) LANGUAGE plpgsql STABLE SECURITY DEFINER ROWS 1 AS $$
DECLARE
    opt a_accounting_register_options%ROWTYPE;
    eff_begin timestamp without time zone := coalesce(in_begin_period, '0001-01-01 00:00:00'::timestamp);
    eff_end timestamp without time zone := coalesce(in_end_period, '3999-11-01 00:00:00'::timestamp);
    begin_rec_norm uuid := CASE WHEN a_accounting_is_empty_ref(in_begin_rec) THEN NULL::uuid ELSE in_begin_rec END;
    end_rec_norm uuid := CASE WHEN a_accounting_is_empty_ref(in_end_rec) THEN NULL::uuid ELSE in_end_rec END;
    begin_aligned boolean;
    end_aligned boolean;
    win_start timestamp without time zone;
    win_end timestamp without time zone;
    is_eligible boolean;
BEGIN
    PERFORM a_accounting_require_totals_enabled(in_type_id);
    SELECT * INTO STRICT opt FROM a_accounting_register_options WHERE type_id = in_type_id;

    is_eligible := CASE WHEN opt.unfiltered_totals IS NOT NULL
        THEN coalesce(in_aux_kind, 'at') = ANY(opt.unfiltered_totals)
        ELSE a_accounting_totals_eligible_scope(in_type_id, coalesce(in_aux_kind, 'at')) END;

    -- AT*/CT can only supply whole months >= 'month' granularity when monthly totals exist AND RLS eligibility holds.
    IF is_eligible IS NOT TRUE
       OR in_periodicity IN ('record', 'second', 'minute', 'hour', 'day', 'week', 'ten_days', 'recorder')
       OR opt.last_period <= '0001-01-01 00:00:00'::timestamp THEN
        at_from := NULL; at_to_excl := NULL;
        head_active := true; head_to_excl := NULL;
        tail_active := false; tail_from := NULL;
        RETURN NEXT; RETURN;
    END IF;

    begin_aligned := in_begin_period IS NOT NULL
        AND eff_begin = date_trunc('month', eff_begin)
        AND begin_rec_norm IS NULL AND coalesce(in_begin_adj, 0) = 0 AND coalesce(in_begin_inclusive, true);
    end_aligned := in_end_period IS NOT NULL
        AND eff_end = date_trunc('month', eff_end)
        AND end_rec_norm IS NULL AND coalesce(in_end_adj, 0) = 0 AND NOT coalesce(in_end_inclusive, true);

    win_start := CASE WHEN begin_aligned THEN eff_begin ELSE date_trunc('month', eff_begin) + interval '1 month' END;
    win_end := CASE WHEN end_aligned THEN eff_end ELSE date_trunc('month', eff_end) END;

    -- A start before the calculated window selects the journal for the
    -- turnover leg of all three tables. The opening balance has its own plan.
    IF in_begin_period IS NULL OR win_start < opt.min_calculated_period THEN
        at_from := NULL; at_to_excl := NULL;
        head_active := true; head_to_excl := NULL;
        tail_active := false; tail_from := NULL;
        RETURN NEXT; RETURN;
    END IF;

    -- Restrict full-month window to [min_calculated_period .. last_period + 1 month)
    at_from := greatest(win_start, opt.min_calculated_period);
    at_to_excl := least(win_end, opt.last_period + interval '1 month');

    IF at_to_excl <= at_from THEN
        at_from := NULL; at_to_excl := NULL;
        head_active := true; head_to_excl := NULL;
        tail_active := false; tail_from := NULL;
        RETURN NEXT; RETURN;
    END IF;

    head_active := (eff_begin < at_from) OR NOT begin_aligned AND eff_begin = at_from;
    head_to_excl := at_from;
    tail_active := (eff_end > at_to_excl) OR (eff_end = at_to_excl AND (coalesce(in_end_inclusive, false) OR end_rec_norm IS NOT NULL));
    tail_from := at_to_excl;
    RETURN NEXT;
END;
$$;
DO $path$ BEGIN
    EXECUTE format('ALTER FUNCTION %1$I.a_accounting_turnover_plan(text, timestamp without time zone, integer, uuid, boolean, timestamp without time zone, integer, uuid, boolean, text, text) SET search_path = pg_catalog, %1$I, pg_temp', current_schema());
END $path$;
REVOKE ALL ON FUNCTION a_accounting_turnover_plan(text, timestamp without time zone, integer, uuid, boolean, timestamp without time zone, integer, uuid, boolean, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION a_accounting_turnover_plan(text, timestamp without time zone, integer, uuid, boolean, timestamp without time zone, integer, uuid, boolean, text, text) TO r1_runtime;

-- Synchronize cached COA metadata (account flags & ordered ext_dimension_types$) from live table.
CREATE OR REPLACE PROCEDURE a_accounting_sync_coa_table(in_coa_type_id text)
LANGUAGE plpgsql AS $$
DECLARE
    coa a_accounting_coa_binding%ROWTYPE;
    flag_pairs text;
    ext_flag_pairs text;
    ext_sql text;
BEGIN
    SELECT * INTO STRICT coa FROM a_accounting_coa_binding WHERE coa_type_id = in_coa_type_id;
    DELETE FROM a_accounting_account_ext_dim WHERE coa_type_id = in_coa_type_id;
    DELETE FROM a_accounting_account_meta WHERE coa_type_id = in_coa_type_id;

    SELECT coalesce(string_agg(format('%L, coalesce((to_jsonb(c) ->> %L)::boolean, false)', f->>'name', f->>'col'), ', '), '')
      INTO flag_pairs
      FROM jsonb_array_elements(coa.accounting_flags) f;

    EXECUTE format(
        'INSERT INTO a_accounting_account_meta (coa_type_id, account_ref, parent_ref, code, account_type, off_balance, ext_dim_count, flags) '
        'SELECT %L, c."ref$"::uuid, %s, coalesce(c."code$"::text, ''''), coalesce(c."account_type$"::smallint, 0), '
        'coalesce((to_jsonb(c) ->> ''off_balance$'')::boolean, false), '
        '%s, jsonb_build_object(%s) FROM %I.%I c',
        in_coa_type_id,
        CASE WHEN EXISTS (SELECT FROM a_type_field_map WHERE owner_id = in_coa_type_id AND field_name = 'parent$')
             THEN 'NULLIF(c."parent$"::uuid, a_accounting_empty_uuid(' || quote_literal(in_coa_type_id) || '))' ELSE 'NULL::uuid' END,
        CASE WHEN coa.ext_dim_field IS NOT NULL
             THEN format('coalesce(cardinality(c.%I), 0)::smallint', coa.ext_dim_field) ELSE '0::smallint' END,
        flag_pairs,
        current_schema(), coa.table_name
    );

    IF coa.ext_dim_field IS NOT NULL THEN
        SELECT coalesce(string_agg(format('%L, coalesce((to_jsonb(r) ->> %L)::boolean, false)', f->>'name', f->>'col'), ', '), '')
          INTO ext_flag_pairs
          FROM jsonb_array_elements(coa.ext_dimension_accounting_flags) f;

        ext_sql := format(
            'INSERT INTO a_accounting_account_ext_dim (coa_type_id, account_ref, line_no, kind_ref, turnovers_only, flags) '
            'SELECT %L, c."ref$"::uuid, r.ordinality::smallint, r.%I::uuid, '
            'coalesce((to_jsonb(r) ->> %L)::boolean, false), jsonb_build_object(%s) '
            'FROM %I.%I c CROSS JOIN LATERAL unnest(c.%I) WITH ORDINALITY AS r '
            'WHERE NOT a_accounting_is_empty_ref(r.%I::uuid)',
            in_coa_type_id, coa.ext_dim_kind_field, coa.ext_dim_to_field, ext_flag_pairs,
            current_schema(), coa.table_name, coa.ext_dim_field, coa.ext_dim_kind_field
        );
        EXECUTE ext_sql;
    END IF;
END;
$$;
REVOKE ALL ON PROCEDURE a_accounting_sync_coa_table(text) FROM PUBLIC, r1_runtime;

-- Helper: build a type-aware non-empty predicate for any scalar/reference column.
CREATE OR REPLACE FUNCTION a_accounting_non_empty_expr(
    in_schema text,
    in_table name,
    in_col name,
    in_alias text
) RETURNS text
LANGUAGE plpgsql STABLE AS $$
DECLARE
    col record;
    expr text := format('%I.%I',in_alias,in_col);
BEGIN
    IF in_schema IS DISTINCT FROM current_schema() THEN RAISE EXCEPTION 'Unexpected accounting schema'; END IF;
    SELECT f.field_type_typ, f.field_type_id INTO STRICT col
      FROM a_type_field_map f WHERE f.owner_name=in_table AND f.field_name=in_col;
    -- A disabled scalar Boolean has its default false value. In a union even
    -- false selects a branch, unlike a composite with no selected member.
    IF col.field_type_typ = 'md_boolean' THEN RETURN format('%s IS TRUE',expr); END IF;
    RETURN a_register_dimension_filled(col.field_type_typ,col.field_type_id,expr);
END;
$$;
REVOKE ALL ON FUNCTION a_accounting_non_empty_expr(text, name, name, text) FROM PUBLIC, r1_runtime;

-- Helper: verify that a composite md_scalar_ref_union value matches the Chart of Characteristic Types target.
CREATE OR REPLACE FUNCTION a_accounting_val_type_matches(
    in_val jsonb,
    in_target_typ a_type_typ,
    in_target_t_typ a_t_typ,
    in_target_id text,
    in_ref_ids text[]
) RETURNS boolean
LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE
    branches text[];
    b text;
BEGIN
    IF in_target_id IS NULL THEN RETURN false; END IF;
    IF in_val IS NULL THEN RETURN true; END IF;
    IF jsonb_typeof(in_val) <> 'object' THEN
        RETURN false;
    END IF;
    SELECT coalesce(array_agg(e.key), '{}')
      INTO branches
      FROM jsonb_each(in_val) e
     WHERE jsonb_typeof(e.value) <> 'null';
    IF cardinality(branches) = 0 THEN
        RETURN true;
    END IF;
    IF cardinality(branches) > 1 THEN
        RETURN false;
    END IF;
    b := branches[1];
    IF in_target_t_typ IN ('f', 't') THEN
        RETURN b = 'r' AND right(coalesce(in_val ->> 'r', ''), 4) = right(in_target_id, 4);
    ELSIF in_target_t_typ = 'u' THEN
        RETURN b = 'r' AND right(coalesce(in_val ->> 'r', ''), 4) = ANY(
            ARRAY(SELECT right(x, 4) FROM unnest(coalesce(in_ref_ids, '{}')) x)
        );
    ELSIF in_target_typ = 'md_string' THEN
        RETURN b = 's';
    ELSIF in_target_typ = 'md_number' THEN
        RETURN b = 'n';
    ELSIF in_target_typ = 'md_boolean' THEN
        RETURN b = 'b';
    ELSIF in_target_typ = 'md_temporal' THEN
        RETURN b = 't';
    END IF;
    RETURN false;
END;
$$;
REVOKE ALL ON FUNCTION a_accounting_val_type_matches(jsonb, a_type_typ, a_t_typ, text, text[]) FROM PUBLIC, r1_runtime;

-- Validate the public [tag, value] representation before a domain cast
-- can round numbers, truncate strings, or substitute a scalar for JSON null.
CREATE OR REPLACE PROCEDURE a_accounting_validate_input(in_type_id text, in_rows jsonb)
LANGUAGE plpgsql AS $$
DECLARE
    reg a_accounting_register_binding%ROWTYPE;
    num_digits integer;
    num_scale integer;
    str_length integer;
    invalid_field text;
    invalid_id text;
BEGIN
    SELECT * INTO STRICT reg FROM a_accounting_register_binding WHERE type_id = in_type_id;
    IF reg.max_ext_dimension_count = 0 OR in_rows = '[]'::jsonb THEN RETURN; END IF;
    SELECT max((p.typtypmod - 4) >> 16) FILTER (WHERE f.field_id='n' AND p.typbasetype='numeric'::regtype),
           max((p.typtypmod - 4) & 65535) FILTER (WHERE f.field_id='n' AND p.typbasetype='numeric'::regtype),
           max(p.typtypmod - 4) FILTER (WHERE f.field_id='s' AND p.typbasetype IN ('varchar'::regtype, 'bpchar'::regtype))
      INTO num_digits, num_scale, str_length
      FROM a_type_field_map f
      JOIN a_type_map m ON m.id=f.field_type_id
      JOIN pg_type p ON p.oid=m.type_oid AND p.typtypmod >= 4
     WHERE f.owner_id=reg.ext_dim_union_type_id;

    SELECT f.field_name, f.field_id INTO invalid_field, invalid_id
    FROM jsonb_array_elements(in_rows) WITH ORDINALITY row_input(data,n)
    CROSS JOIN jsonb_array_elements(reg.ext_slots_dr || reg.ext_slots_cr || reg.ext_slots_single) AS slot(def)
    JOIN a_type_field_map f ON f.owner_id=in_type_id AND f.field_name = slot.def->>'val_col'
    CROSS JOIN LATERAL (SELECT row_input.data -> f.field_id) raw(v)
    WHERE raw.v IS NOT NULL AND raw.v <> 'null'::jsonb AND NOT coalesce(
        CASE
            WHEN jsonb_typeof(v) <> 'array' THEN false
            WHEN jsonb_array_length(v) <> 2 OR jsonb_typeof(v->0) <> 'number' THEN false
            WHEN v->>0 = '0' THEN jsonb_typeof(v->1) = 'string'
            WHEN v->>0 = '1' THEN v->1 IN ('0'::jsonb, '1'::jsonb)
            WHEN v->>0 = '2' AND jsonb_typeof(v->1) = 'number' THEN
                num_scale IS NULL OR (scale(trim_scale((v->>1)::numeric)) <= num_scale AND
                    abs((v->>1)::numeric) < power(10::numeric, num_digits - num_scale))
            WHEN v->>0 = '3' THEN jsonb_typeof(v->1) = 'string' AND (str_length IS NULL OR length(v->>1) <= str_length)
            WHEN v->>0 = '4' THEN jsonb_typeof(v->1) = 'string' AND
                v->>1 ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}([.][0-9]{3})?Z$'
            ELSE false
        END, false)
    ORDER BY row_input.n, f.attnum LIMIT 1;
    IF FOUND THEN
        RAISE EXCEPTION USING MESSAGE = a_message_wire('e',
            format('Invalid extra dimension value or precision in "%s"', invalid_field), ARRAY[invalid_id::integer]);
    END IF;
END;
$$;
REVOKE ALL ON PROCEDURE a_accounting_validate_input(text, jsonb) FROM PUBLIC, r1_runtime;

-- The absence of a dictionary key differs from a key explicitly set to
-- Undefined. A sole possible type supplies its empty value only on omission.
CREATE OR REPLACE FUNCTION a_accounting_omitted_value(
    in_typ a_type_typ, in_t_typ a_t_typ, in_id text
) RETURNS jsonb LANGUAGE plpgsql IMMUTABLE AS $$
BEGIN
    IF in_id IS NULL THEN
        RAISE EXCEPTION USING MESSAGE = a_message_wire('e', 'Unknown extra dimension or value type');
    ELSIF in_t_typ IN ('f', 't') THEN
        RETURN jsonb_build_object('r', a_accounting_empty_uuid(in_id));
    ELSIF in_typ = 'md_string' THEN
        RETURN jsonb_build_object('s', ''::text);
    ELSIF in_typ = 'md_number' THEN
        RETURN jsonb_build_object('n', 0);
    ELSIF in_typ = 'md_boolean' THEN
        RETURN jsonb_build_object('b', false);
    ELSIF in_typ = 'md_temporal' THEN
        RETURN jsonb_build_object('t', timestamp '0001-01-01');
    ELSIF in_t_typ = 'u' OR in_typ = 'md_scalar_ref_union' THEN
        RETURN '{}'::jsonb;
    END IF;
    RAISE EXCEPTION USING MESSAGE = a_message_wire('e', 'Invalid extra dimension value type');
END;
$$;
REVOKE ALL ON FUNCTION a_accounting_omitted_value(a_type_typ, a_t_typ, text) FROM PUBLIC, r1_runtime;

-- A position absent on this side is physically NULL. The kind stays non-null
-- for a present position with an explicitly undefined or typed empty value.
CREATE OR REPLACE FUNCTION a_accounting_slot_columns(binding jsonb)
RETURNS text[] LANGUAGE sql IMMUTABLE AS $$
    SELECT ARRAY(
        SELECT c
          FROM jsonb_array_elements(coalesce(binding->'ext_slots_dr','[]') ||
              coalesce(binding->'ext_slots_cr','[]') || coalesce(binding->'ext_slots_single','[]')) slots(s)
          CROSS JOIN LATERAL unnest(ARRAY[s->>'kind_col',s->>'val_col']) col(c)
    )
$$;
REVOKE ALL ON FUNCTION a_accounting_slot_columns(jsonb) FROM PUBLIC, r1_runtime;

-- SQL NULL marks an unavailable field. Loaded numeric zero and explicit
-- nonempty values remain distinct from ordinary unavailable fields.
CREATE OR REPLACE FUNCTION a_accounting_sparse_columns(binding jsonb)
RETURNS text[] LANGUAGE sql IMMUTABLE AS $$
    SELECT a_accounting_slot_columns(binding) || ARRAY(
        SELECT col FROM jsonb_array_elements(binding->'dimensions' || (binding->'resources')) fields(f)
        CROSS JOIN LATERAL unnest(CASE WHEN (binding->>'correspondence')::boolean
            THEN ARRAY[f->>'dr_col',f->>'cr_col'] ELSE ARRAY[f->>'col'] END) cols(col)
        WHERE nullif(f->>'accounting_flag','') IS NOT NULL AND col IS NOT NULL
    )
$$;
REVOKE ALL ON FUNCTION a_accounting_sparse_columns(jsonb) FROM PUBLIC, r1_runtime;

-- Build a typed projection with overrides, leaving all other columns untouched.
-- Expressions are composed only from the published descriptor, never from values.
CREATE OR REPLACE FUNCTION a_accounting_projection(reg a_accounting_register_binding, overrides jsonb)
RETURNS text LANGUAGE sql STABLE AS $projection$
    SELECT format('ROW(%s)::%s',string_agg(coalesce(overrides->>a.attname::text,format('r.%I',a.attname)),
        ',' ORDER BY a.attnum),a.attrelid::regclass)
    FROM pg_attribute a WHERE a.attrelid=format('%I.%I',current_schema(),reg.table_name)::regclass
        AND a.attnum>0 AND NOT a.attisdropped GROUP BY a.attrelid
$projection$;
REVOKE ALL ON FUNCTION a_accounting_projection(a_accounting_register_binding,jsonb) FROM PUBLIC,r1_runtime;

CREATE OR REPLACE PROCEDURE a_accounting_normalize_flags(
    reg a_accounting_register_binding, INOUT records anyarray, loading boolean, published boolean
) LANGUAGE plpgsql AS $$
DECLARE
    f jsonb;
    side text;
    col text;
    acc text;
    enabled text;
    typed_empty text;
    expr text;
    projection text[] := '{}';
    differences text[] := '{}';
    overrides jsonb:='{}';
BEGIN
    -- Load writes the supplied representation, even when a normal
    -- write would substitute a typed default or disable a field.
    IF loading THEN RETURN; END IF;
    FOR f IN SELECT value FROM jsonb_array_elements(reg.dimensions || reg.resources)
        WHERE nullif(value->>'accounting_flag','') IS NOT NULL
          AND NOT (reg.correspondence AND (value->>'balance')::boolean)
    LOOP
        FOREACH side IN ARRAY (CASE WHEN reg.correspondence THEN ARRAY['dr','cr'] ELSE ARRAY[''] END) LOOP
            col := f->>(CASE WHEN side='' THEN 'col' ELSE side||'_col' END);
            acc := CASE WHEN side='' THEN 'account$' ELSE 'account_'||side||'$' END;
            enabled := format('EXISTS (SELECT FROM a_accounting_account_meta a WHERE a.coa_type_id=$1 '
                'AND a.account_ref=r.%I AND (a.flags->>%L)::boolean)', acc, f->>'accounting_flag');
            SELECT a_conf_json_value_sql('field',m.field_type_id,m.field_typ,'null'::jsonb)
              INTO STRICT typed_empty FROM a_type_field_map m WHERE m.owner_id=reg.type_id AND m.field_name=col;
            expr := format('CASE WHEN %s THEN coalesce(r.%I,%s) END',enabled,col,typed_empty);
            projection := array_append(projection,format('%I=%s',col,expr));
            overrides:=overrides||jsonb_build_object(col,expr);
            differences := array_append(differences,format('r.%I IS DISTINCT FROM (%s)',col,expr));
        END LOOP;
    END LOOP;
    IF cardinality(projection)>0 THEN
        IF published THEN
            EXECUTE format('UPDATE %I.%I r SET %s WHERE %s',current_schema(),reg.table_name,
                array_to_string(projection,','),array_to_string(differences,' OR ')) USING reg.coa_type_id;
        ELSE
            EXECUTE format('SELECT ARRAY(SELECT %s FROM unnest($2) r ORDER BY r."rn$")',
                a_accounting_projection(reg,overrides)) INTO records USING reg.coa_type_id,records;
        END IF;
    END IF;
END;
$$;
REVOKE ALL ON PROCEDURE a_accounting_normalize_flags(a_accounting_register_binding,anyarray,boolean,boolean) FROM PUBLIC,r1_runtime;

-- Build one typed relation per side. Keep empty composite values intact.
CREATE OR REPLACE FUNCTION a_accounting_slot_values(in_slots jsonb)
RETURNS text LANGUAGE sql IMMUTABLE AS $$
    SELECT string_agg(format('(r.%I::uuid, r.%I)', s ->> 'kind_col', s ->> 'val_col'), ', ' ORDER BY n)
    FROM jsonb_array_elements(in_slots) WITH ORDINALITY slots(s,n)
$$;
REVOKE ALL ON FUNCTION a_accounting_slot_values(jsonb) FROM PUBLIC, r1_runtime;

-- A load may contain more keys than the number of account positions.
-- These key/value pairs are primary movement data. They are not exposed
-- as extra positions on the account or as an application reference type.
CREATE TABLE IF NOT EXISTS a_accounting_key_table(
    type_id text PRIMARY KEY,
    table_name name NOT NULL UNIQUE
);
REVOKE ALL ON TABLE a_accounting_key_table FROM PUBLIC, r1_runtime;

CREATE OR REPLACE FUNCTION a_accounting_key_relation(reg a_accounting_register_binding)
RETURNS text LANGUAGE sql STABLE AS $$
    SELECT format('%I.%I',current_schema(),'a_accounting_keys_' || reg.hex)
$$;
REVOKE ALL ON FUNCTION a_accounting_key_relation(a_accounting_register_binding) FROM PUBLIC, r1_runtime;

CREATE OR REPLACE PROCEDURE a_accounting_prepare_key_table(reg a_accounting_register_binding, retiring boolean)
LANGUAGE plpgsql AS $$
DECLARE
    rel text := a_accounting_key_relation(reg);
    registered name;
    populated boolean;
    compatible boolean;
BEGIN
    SELECT table_name INTO registered FROM a_accounting_key_table WHERE type_id=reg.type_id;
    IF FOUND THEN
        IF rel<>format('%I.%I',current_schema(),registered) OR to_regclass(rel) IS NULL THEN
            RAISE EXCEPTION 'Missing primary accounting key table for %',reg.type_id;
        END IF;
        IF NOT retiring THEN
            SELECT count(*)=3 AND bool_and(a.atttypid=to_regtype(format('%I.%I',current_schema(),f.required)))
              INTO compatible FROM pg_attribute a
              JOIN (VALUES ('recorder$',reg.recorder_domain),('kind$',reg.plan_ref_domain),
                  ('val$',reg.ext_dim_union_type_name)) f(col,required) ON a.attname=f.col
             WHERE a.attrelid=rel::regclass AND NOT a.attisdropped;
            IF compatible THEN RETURN; END IF;
        END IF;
        EXECUTE format('SELECT EXISTS (SELECT FROM %s)',rel) INTO populated;
        IF populated THEN
            RAISE EXCEPTION 'Incompatible change to the loaded accounting dimensions of %',reg.table_name;
        END IF;
        EXECUTE format('DROP TABLE %s RESTRICT',rel);
        DELETE FROM a_accounting_key_table WHERE type_id=reg.type_id;
    END IF;
    IF retiring THEN RETURN; END IF;
    EXECUTE format('CREATE TABLE %s ("recorder$" %I.%I NOT NULL,"rn$" integer NOT NULL,'
        '"side$" smallint NOT NULL CHECK ("side$" IN (0,1)),"kind$" %I.%I NOT NULL,"val$" %I.%I NOT NULL,'
        'PRIMARY KEY ("recorder$","rn$","side$","kind$"))',
        rel,current_schema(),reg.recorder_domain,current_schema(),reg.plan_ref_domain,
        current_schema(),reg.ext_dim_union_type_name);
    EXECUTE format('REVOKE ALL ON TABLE %s FROM PUBLIC,r1_runtime',rel);
    INSERT INTO a_accounting_key_table VALUES (reg.type_id,'a_accounting_keys_'||reg.hex);
END;
$$;
REVOKE ALL ON PROCEDURE a_accounting_prepare_key_table(a_accounting_register_binding,boolean) FROM PUBLIC,r1_runtime;

-- A loaded set containing a line with no resolved account keeps its explicit
-- keys in ED only. This applies to the whole set, including valid lines.
CREATE OR REPLACE FUNCTION a_accounting_unresolved(reg a_accounting_register_binding, src anyarray)
RETURNS boolean LANGUAGE plpgsql STABLE STRICT AS $$
DECLARE
    unresolved boolean;
BEGIN
    IF reg.max_ext_dimension_count=0 THEN RETURN false; END IF;
    EXECUTE format(
        'SELECT EXISTS (SELECT FROM %s r WHERE NOT EXISTS (SELECT FROM a_accounting_account_meta m '
        'WHERE m.coa_type_id=$1 AND m.account_ref IN (%s)))',
        'unnest($2)', CASE WHEN reg.correspondence THEN 'r."account_dr$",r."account_cr$"' ELSE 'r."account$"' END)
    INTO unresolved USING reg.coa_type_id,src;
    RETURN unresolved;
END;
$$;
REVOKE ALL ON FUNCTION a_accounting_unresolved(a_accounting_register_binding,anyarray) FROM PUBLIC,r1_runtime;

-- Extract explicit keys outside journal positions after BeforeWrite, in stored line order.
-- Only the scoped old rows can lose their keys. Any error rolls the entire
-- set (including the following INSERT and all changes here) back together.
CREATE OR REPLACE PROCEDURE a_accounting_save_keys(
    target text, prev anyarray, next_rows anyarray, loading boolean, additions jsonb
) LANGUAGE plpgsql AS $$
DECLARE
    reg a_accounting_register_binding%ROWTYPE;
    rel text;
    side integer;
    slots jsonb;
    account_col name;
    slot jsonb;
    val_field a_type_field_map%ROWTYPE;
    raw jsonb;
    typed text;
    inserted integer;
    keys_only boolean;
    entry jsonb;
BEGIN
    SELECT * INTO STRICT reg FROM a_accounting_register_binding WHERE type_id=target;
    IF additions IS NOT NULL AND (NOT loading OR next_rows IS NULL OR reg.max_ext_dimension_count=0
        OR jsonb_typeof(additions)<>'array') THEN
        RAISE EXCEPTION 'Invalid additional accounting dimensions';
    END IF;
    IF reg.max_ext_dimension_count=0 THEN RETURN; END IF;
    rel := a_accounting_key_relation(reg);
    IF prev IS NOT NULL THEN
        EXECUTE format('DELETE FROM %s k USING %s p WHERE k."recorder$"=p."recorder$" AND k."rn$"=p."rn$"',rel,'unnest($1)') USING prev;
    END IF;
    IF NOT loading OR next_rows IS NULL THEN RETURN; END IF;
    keys_only:=a_accounting_unresolved(reg,next_rows);

    FOR side IN 0..(CASE WHEN reg.correspondence THEN 1 ELSE 0 END) LOOP
        slots := CASE WHEN NOT reg.correspondence THEN reg.ext_slots_single
                      WHEN side=0 THEN reg.ext_slots_dr ELSE reg.ext_slots_cr END;
        account_col := CASE WHEN NOT reg.correspondence THEN 'account$'
                      WHEN side=0 THEN 'account_dr$' ELSE 'account_cr$' END;
        EXECUTE format(
            'INSERT INTO %s SELECT r."recorder$",r."rn$",%s,k.kind,'
            'coalesce(k.val,jsonb_populate_record(NULL::%I.%I,''{}'')) '
            'FROM %s r CROSS JOIN LATERAL (VALUES %s) k(kind,val) '
            'WHERE NOT a_accounting_is_empty_ref(k.kind) AND ($2 OR NOT EXISTS ('
            'SELECT FROM a_accounting_account_ext_dim e WHERE e.coa_type_id=$1 '
            'AND e.account_ref=r.%I AND e.kind_ref=k.kind))',
            rel,side,current_schema(),reg.ext_dim_union_type_name,
            'unnest($3)',a_accounting_slot_values(slots),account_col) USING reg.coa_type_id,keys_only,next_rows;
    END LOOP;

    IF additions IS NULL THEN RETURN; END IF;
    slot := (reg.ext_slots_dr||reg.ext_slots_single)->0;
    SELECT * INTO STRICT val_field FROM a_type_field_map f
        WHERE f.owner_id=target AND f.field_name=slot->>'val_col';
    FOR entry IN SELECT value FROM jsonb_array_elements(additions) LOOP
        IF (jsonb_typeof(entry)='object' AND entry ?& ARRAY['line','side','kind','value']
                AND entry-ARRAY['line','side','kind','value']='{}'
                AND jsonb_typeof(entry->'line')='number' AND (entry->>'line') ~ '^[1-9][0-9]*$'
                AND (entry->'side'='0' OR reg.correspondence AND entry->'side'='1')
                AND jsonb_typeof(entry->'kind')='string'
                AND right(entry->>'kind',4)=right(reg.plan_type_id,4)
                AND NOT a_accounting_is_empty_ref((entry->>'kind')::uuid)) IS NOT TRUE THEN
            RAISE EXCEPTION 'Invalid additional accounting key';
        END IF;
        raw := entry->'value';
        CALL a_accounting_validate_input(target,jsonb_build_array(jsonb_build_object(val_field.field_id,raw)));
        typed := a_conf_json_value_sql('field',val_field.field_type_id,val_field.field_typ,raw);
        account_col := CASE WHEN NOT reg.correspondence THEN 'account$'
                        WHEN entry->'side'='0' THEN 'account_dr$' ELSE 'account_cr$' END;
        EXECUTE format(
            'INSERT INTO %s SELECT r."recorder$",r."rn$",$2,$3,'
            'coalesce(v.val,jsonb_populate_record(NULL::%I.%I,''{}'')) '
            'FROM %s r CROSS JOIN (SELECT %s AS val) v '
            'LEFT JOIN %I.%I p ON p."ref$"=$3 LEFT JOIN a_type_map t ON t.id=p."type$"::text '
            'WHERE r."rn$"=$1 AND (p."ref$" IS NULL OR a_accounting_val_type_matches('
            'to_jsonb(v.val),t.typ,t.t_typ,t.id,t.reference_type_ids)) AND ($5 OR NOT EXISTS ('
            'SELECT FROM a_accounting_account_ext_dim e WHERE e.coa_type_id=$4 '
            'AND e.account_ref=r.%I AND e.kind_ref=$3))',
            rel,current_schema(),reg.ext_dim_union_type_name,'unnest($6)',typed,current_schema(),reg.plan_table,account_col)
            USING (entry->>'line')::integer,(entry->>'side')::smallint,(entry->>'kind')::uuid,reg.coa_type_id,keys_only,next_rows;
        GET DIAGNOSTICS inserted = ROW_COUNT;
        IF inserted<>1 THEN RAISE EXCEPTION 'Additional accounting key has no line, is assigned or has an incompatible value'; END IF;
    END LOOP;
END;
$$;
REVOKE ALL ON PROCEDURE a_accounting_save_keys(text,anyarray,anyarray,boolean,jsonb) FROM PUBLIC,r1_runtime;

-- Attach only to rows already returned by the authorized set reader.
-- A wire conversion uses the local field metadata and the physical union.
CREATE OR REPLACE FUNCTION a_accounting_with_keys(target text, rows_in jsonb, as_fields boolean)
RETURNS jsonb LANGUAGE plpgsql STABLE AS $$
DECLARE
    reg a_accounting_register_binding%ROWTYPE;
    result jsonb;
BEGIN
    IF rows_in='[]' THEN RETURN rows_in; END IF;
    SELECT * INTO reg FROM a_accounting_register_binding WHERE type_id=target;
    IF NOT FOUND OR reg.max_ext_dimension_count=0 THEN RETURN rows_in; END IF;
    EXECUTE format(
        'SELECT jsonb_agg(CASE WHEN items IS NULL THEN x ELSE x||jsonb_build_object(''@dimensions'',items) END '
        'ORDER BY seq) FROM jsonb_array_elements($1) WITH ORDINALITY r(x,seq) '
        'LEFT JOIN LATERAL (SELECT jsonb_agg(jsonb_build_object(''side'',k."side$",''kind'',k."kind$",'
        '''value'',%s) ORDER BY k."side$",k."kind$") AS items '
        'FROM %s k WHERE k."recorder$"=(x->>%L)::uuid AND k."rn$"=(x->>%L)::integer) a ON true',
        CASE WHEN as_fields THEN 'a_conf_union_json($2,to_jsonb(k."val$"))' ELSE 'to_jsonb(k."val$")' END,
        a_accounting_key_relation(reg),CASE WHEN as_fields THEN '-14' ELSE 'recorder$' END,
        CASE WHEN as_fields THEN '-12' ELSE 'rn$' END)
        INTO result USING rows_in,reg.ext_dim_union_type_id;
    RETURN result;
END;
$$;
REVOKE ALL ON FUNCTION a_accounting_with_keys(text,jsonb,boolean) FROM PUBLIC,r1_runtime;

CREATE OR REPLACE PROCEDURE a_accounting_normalize_ext_slots(
    in_reg a_accounting_register_binding,
    INOUT records anyarray,
    in_acc_filter uuid,
    published boolean
) LANGUAGE plpgsql AS $$
DECLARE
    side_idx integer;
    slots jsonb;
    acc_col text;
    slot jsonb;
    lat text;
    lat_joins text := '';
    proj text[] := ARRAY['r.ctid AS rid'];
    sets text[] := '{}';
    differences text[] := '{}';
    filters text[] := '{}';
    union_type text;
    i integer;
    overrides jsonb:='{}';
BEGIN
    IF in_reg.max_ext_dimension_count <= 0 THEN RETURN; END IF;
    union_type := format('%I.%I', current_schema(), in_reg.ext_dim_union_type_name);
    FOR side_idx IN 1..(CASE WHEN in_reg.correspondence THEN 2 ELSE 1 END) LOOP
        IF NOT in_reg.correspondence THEN
            slots := in_reg.ext_slots_single; acc_col := 'account$';
        ELSIF side_idx = 1 THEN
            slots := in_reg.ext_slots_dr; acc_col := 'account_dr$';
        ELSE
            slots := in_reg.ext_slots_cr; acc_col := 'account_cr$';
        END IF;
        lat := 'slot' || side_idx;
        lat_joins := lat_joins || format(
            ' CROSS JOIN LATERAL ('
            'SELECT array_agg(e.kind_ref ORDER BY e.line_no) kinds, '
            'array_agg(jsonb_populate_record(NULL::%s, CASE WHEN v.kind IS NOT NULL THEN coalesce(to_jsonb(v.val), ''{}'') '
            'ELSE a_accounting_omitted_value(t.typ, t.t_typ, t.id) END) ORDER BY e.line_no) vals '
            'FROM a_accounting_account_ext_dim e '
            'LEFT JOIN (VALUES %s) v(kind, val) ON v.kind = e.kind_ref '
            'LEFT JOIN %I.%I p ON p."ref$" = e.kind_ref '
            'LEFT JOIN a_type_map t ON t.id = p."type$"::text '
            'WHERE e.coa_type_id = $1 AND e.account_ref = r.%I::uuid) %I',
            union_type, a_accounting_slot_values(slots), current_schema(), in_reg.plan_table, acc_col, lat
        );
        filters := filters || format('r.%I::uuid = $2', acc_col);
        FOR i IN 1..in_reg.max_ext_dimension_count LOOP
            slot := slots -> (i - 1);
            proj := proj
                || format('%I.kinds[%s]::%I.%I AS %I', lat, i, current_schema(), in_reg.plan_ref_domain, slot ->> 'kind_col')
                || format('%I.vals[%s] AS %I', lat, i, slot ->> 'val_col');
            overrides:=overrides||jsonb_build_object(slot->>'kind_col',
                format('%I.kinds[%s]::%I.%I',lat,i,current_schema(),in_reg.plan_ref_domain),
                slot->>'val_col',format('%I.vals[%s]',lat,i));
            sets := sets || format('%1$I = n.%1$I', slot ->> 'kind_col') || format('%1$I = n.%1$I', slot ->> 'val_col');
            differences := differences || format('t.%1$I IS DISTINCT FROM n.%1$I OR t.%2$I IS DISTINCT FROM n.%2$I',
                slot ->> 'kind_col', slot ->> 'val_col');
        END LOOP;
    END LOOP;
    IF published THEN
        EXECUTE format('UPDATE %1$s t SET %2$s FROM (SELECT %3$s FROM %1$s r%4$s%5$s) n WHERE t.ctid = n.rid AND (%6$s)',
            format('%I.%I',current_schema(),in_reg.table_name), array_to_string(sets, ', '), array_to_string(proj, ', '), lat_joins,
            CASE WHEN in_acc_filter IS NULL THEN '' ELSE ' WHERE ' || array_to_string(filters, ' OR ') END,
            array_to_string(differences, ' OR '))
        USING in_reg.coa_type_id, in_acc_filter;
    ELSE
        EXECUTE format('SELECT ARRAY(SELECT %s FROM unnest($2) r%s ORDER BY r."rn$")',
            a_accounting_projection(in_reg,overrides),lat_joins) INTO records USING in_reg.coa_type_id,records;
    END IF;
END;
$$;
REVOKE ALL ON PROCEDURE a_accounting_normalize_ext_slots(a_accounting_register_binding, anyarray, uuid, boolean) FROM PUBLIC, r1_runtime;

-- Validate an inserted/updated Chart of Accounts row and refresh cached COA metadata.
CREATE OR REPLACE PROCEDURE a_accounting_validate_and_sync_coa_row(
    in_coa_type_id text,
    in_ref uuid,
    in_old jsonb,
    in_new jsonb,
    in_load_mode boolean DEFAULT false
) LANGUAGE plpgsql AS $$
DECLARE
    coa a_accounting_coa_binding%ROWTYPE;
    code_val text := coalesce(in_new ->> 'code$', '');
    ext_arr jsonb;
    ext_len integer;
    flag_pairs text;
    ext_flag_pairs text;
    had_old boolean := false;
    old_meta a_accounting_account_meta%ROWTYPE;
    new_meta a_accounting_account_meta%ROWTYPE;
    old_ext jsonb := '[]'::jsonb;
    new_ext jsonb := '[]'::jsonb;
    reg a_accounting_register_binding%ROWTYPE;
    has_moves boolean;
    gated jsonb;
    side text;
    column_name text;
    empty_sql text;
    assignments text[];
BEGIN
    SELECT * INTO coa FROM a_accounting_coa_binding WHERE coa_type_id = in_coa_type_id;
    IF NOT FOUND THEN RETURN; END IF;

    -- A mask controls editing and the ordering key. Programmatic writes can use a different spelling.
    IF NOT coalesce(in_load_mode, false) AND NOT coa.auto_order_by_code AND coa.order_length > 0
        AND btrim(coalesce(in_new->>'order$', '')) = '' THEN
        RAISE EXCEPTION USING MESSAGE = a_message_wire('e', 'Order is required for this account', ARRAY[-28]);
    END IF;

    IF coa.ext_dim_field IS NOT NULL THEN
        ext_arr := coalesce(in_new -> coa.ext_dim_field, '[]'::jsonb);
        ext_len := CASE WHEN jsonb_typeof(ext_arr) = 'array' THEN jsonb_array_length(ext_arr) ELSE 0 END;
        IF nullif(in_new->>'predefined_name$', '') IS NULL AND EXISTS (
            SELECT FROM jsonb_array_elements(ext_arr) e WHERE (e->>'predefined$')::boolean
        ) THEN
            RAISE EXCEPTION USING MESSAGE = a_message_wire('e', 'A user-defined account cannot have predefined extra dimension rows');
        END IF;
        IF ext_len > coa.max_ext_dimension_count THEN
            RAISE EXCEPTION USING MESSAGE = a_message_wire('e', format('Account %s exceeds MaxExtDimensionCount (%s)', code_val, coa.max_ext_dimension_count));
        END IF;
        IF EXISTS (
            SELECT 1 FROM jsonb_array_elements(ext_arr) e
             WHERE a_accounting_is_empty_ref((e ->> coa.ext_dim_kind_field)::uuid)
        ) THEN
            RAISE EXCEPTION USING MESSAGE = a_message_wire('e', format('Account %s contains an empty ext dimension kind', code_val));
        END IF;
        IF (SELECT count(DISTINCT e ->> coa.ext_dim_kind_field) FROM jsonb_array_elements(ext_arr) e) <> ext_len THEN
            RAISE EXCEPTION USING MESSAGE = a_message_wire('e', format('Account %s contains duplicate ext dimension kinds', code_val));
        END IF;
    END IF;

    SELECT * INTO old_meta FROM a_accounting_account_meta WHERE coa_type_id = in_coa_type_id AND account_ref = in_ref;
    had_old := FOUND;
    IF had_old THEN
        SELECT coalesce(jsonb_agg(jsonb_build_object(
            'line_no', e.line_no, 'kind_ref', e.kind_ref, 'turnovers_only', e.turnovers_only, 'flags', e.flags
        ) ORDER BY e.line_no), '[]'::jsonb)
          INTO old_ext
          FROM a_accounting_account_ext_dim e
         WHERE e.coa_type_id = in_coa_type_id AND e.account_ref = in_ref;
    END IF;

    DELETE FROM a_accounting_account_ext_dim WHERE coa_type_id = in_coa_type_id AND account_ref = in_ref;
    DELETE FROM a_accounting_account_meta WHERE coa_type_id = in_coa_type_id AND account_ref = in_ref;

    SELECT coalesce(string_agg(format('%L, coalesce((to_jsonb(c) ->> %L)::boolean, false)', f->>'name', f->>'col'), ', '), '')
      INTO flag_pairs
      FROM jsonb_array_elements(coa.accounting_flags) f;

    EXECUTE format(
        'INSERT INTO a_accounting_account_meta (coa_type_id, account_ref, parent_ref, code, account_type, off_balance, ext_dim_count, flags) '
        'SELECT %L, c."ref$"::uuid, %s, coalesce(c."code$"::text, ''''), coalesce(c."account_type$"::smallint, 0), '
        'coalesce((to_jsonb(c) ->> ''off_balance$'')::boolean, false), '
        '%s, jsonb_build_object(%s) FROM %I.%I c WHERE c."ref$" = $1',
        in_coa_type_id,
        CASE WHEN EXISTS (SELECT FROM a_type_field_map WHERE owner_id = in_coa_type_id AND field_name = 'parent$')
             THEN 'NULLIF(c."parent$"::uuid, a_accounting_empty_uuid(' || quote_literal(in_coa_type_id) || '))' ELSE 'NULL::uuid' END,
        CASE WHEN coa.ext_dim_field IS NOT NULL
             THEN format('coalesce(cardinality(c.%I), 0)::smallint', coa.ext_dim_field) ELSE '0::smallint' END,
        flag_pairs,
        current_schema(), coa.table_name
    ) USING in_ref;

    IF coa.ext_dim_field IS NOT NULL THEN
        SELECT coalesce(string_agg(format('%L, coalesce((to_jsonb(r) ->> %L)::boolean, false)', f->>'name', f->>'col'), ', '), '')
          INTO ext_flag_pairs
          FROM jsonb_array_elements(coa.ext_dimension_accounting_flags) f;

        EXECUTE format(
            'INSERT INTO a_accounting_account_ext_dim (coa_type_id, account_ref, line_no, kind_ref, turnovers_only, flags) '
            'SELECT %L, c."ref$"::uuid, r.ordinality::smallint, r.%I::uuid, '
            'coalesce((to_jsonb(r) ->> %L)::boolean, false), jsonb_build_object(%s) '
            'FROM %I.%I c CROSS JOIN LATERAL unnest(c.%I) WITH ORDINALITY AS r '
            'WHERE c."ref$" = $1 AND NOT a_accounting_is_empty_ref(r.%I::uuid)',
            in_coa_type_id, coa.ext_dim_kind_field, coa.ext_dim_to_field, ext_flag_pairs,
            current_schema(), coa.table_name, coa.ext_dim_field, coa.ext_dim_kind_field
        ) USING in_ref;
    END IF;

    IF had_old THEN
        SELECT * INTO STRICT new_meta FROM a_accounting_account_meta WHERE coa_type_id = in_coa_type_id AND account_ref = in_ref;
        SELECT coalesce(jsonb_agg(jsonb_build_object(
            'line_no', e.line_no, 'kind_ref', e.kind_ref, 'turnovers_only', e.turnovers_only, 'flags', e.flags
        ) ORDER BY e.line_no), '[]'::jsonb)
          INTO new_ext
          FROM a_accounting_account_ext_dim e
         WHERE e.coa_type_id = in_coa_type_id AND e.account_ref = in_ref;

        IF old_meta.off_balance IS DISTINCT FROM new_meta.off_balance
           OR old_meta.flags IS DISTINCT FROM new_meta.flags
           OR old_ext IS DISTINCT FROM new_ext THEN
            FOR reg IN SELECT * FROM a_accounting_register_binding WHERE coa_type_id = in_coa_type_id ORDER BY type_id LOOP
                EXECUTE format('LOCK TABLE %I.%I IN SHARE ROW EXCLUSIVE MODE', current_schema(), reg.table_name);
                IF reg.correspondence THEN
                    EXECUTE format('SELECT EXISTS (SELECT 1 FROM %I.%I WHERE "account_dr$"::uuid = $1 OR "account_cr$"::uuid = $1)',
                        current_schema(), reg.table_name) INTO has_moves USING in_ref;
                ELSE
                    EXECUTE format('SELECT EXISTS (SELECT 1 FROM %I.%I WHERE "account$"::uuid = $1)',
                        current_schema(), reg.table_name) INTO has_moves USING in_ref;
                END IF;
                IF NOT coalesce(has_moves, false) THEN CONTINUE; END IF;

                IF in_load_mode IS NOT TRUE AND old_meta.off_balance IS DISTINCT FROM new_meta.off_balance THEN
                    RAISE EXCEPTION USING MESSAGE=a_message_wire('e','Account with postings cannot be modified',ARRAY[-30]);
                END IF;

                -- Turning a flag off clears its fields on the affected side.
                -- Turning it back on does not restore the previous quantities.
                FOREACH side IN ARRAY (CASE WHEN reg.correspondence THEN ARRAY['dr','cr'] ELSE ARRAY[''] END) LOOP
                    assignments := '{}';
                    FOR gated IN SELECT value FROM jsonb_array_elements(reg.dimensions || reg.resources)
                        WHERE NOT (reg.correspondence AND (value->>'balance')::boolean)
                          AND (old_meta.flags->>(value->>'accounting_flag'))::boolean
                              IS DISTINCT FROM (new_meta.flags->>(value->>'accounting_flag'))::boolean
                    LOOP
                        column_name := gated->>(CASE WHEN side='' THEN 'col' ELSE side||'_col' END);
                        SELECT a_conf_json_value_sql('field',f.field_type_id,f.field_typ,'null'::jsonb)
                          INTO STRICT empty_sql FROM a_type_field_map f
                         WHERE f.owner_id=reg.type_id AND f.field_name=column_name;
                        assignments := array_append(assignments,CASE
                            WHEN (new_meta.flags->>(gated->>'accounting_flag'))::boolean
                            THEN format('%1$I=coalesce(%1$I,%2$s)',column_name,empty_sql)
                            ELSE format('%I=NULL',column_name) END);
                    END LOOP;
                    IF cardinality(assignments)>0 THEN
                        EXECUTE format('UPDATE %I.%I SET %s WHERE %I=$1',
                            current_schema(),reg.table_name,array_to_string(assignments,','),
                            CASE WHEN side='' THEN 'account$' ELSE 'account_'||side||'$' END) USING in_ref;
                    END IF;
                END LOOP;

                -- Map by identity, never by ordinal. Unassigned kinds no
                -- longer contribute. New assignments use a typed default.
                IF reg.max_ext_dimension_count > 0 AND old_ext IS DISTINCT FROM new_ext THEN
                    EXECUTE format('CALL %I.a_accounting_normalize_ext_slots($1,NULL::%I.%I[],$2,true)',
                        current_schema(),current_schema(),reg.table_name) USING reg,in_ref;
                END IF;

                CALL a_accounting_refresh_periods(reg.type_id, NULL, NULL, 'metadata');
            END LOOP;
        END IF;
    END IF;
END;
$$;
REVOKE ALL ON PROCEDURE a_accounting_validate_and_sync_coa_row(text, uuid, jsonb, jsonb, boolean) FROM PUBLIC, r1_runtime;

-- Compute expected DDL for auxiliary tables of one accounting register and publish them.
CREATE OR REPLACE PROCEDURE a_accounting_publish_register_tables_one(
    in_reg a_accounting_register_binding,
    OUT out_recreated boolean
) LANGUAGE plpgsql AS $$
DECLARE
    dim jsonb;
    res jsonb;
    k integer;
    i integer;
    rel name;
    sig text;
    old_sig text;
    cols text[];
    key_cols text[];
    ct_rev_cols text[];
    partition_index name;
    padj boolean := in_reg.period_adjustment_length > 0;
BEGIN
    out_recreated := false;

    -- 1. Normalized subconto values relation R$ed (if max_ext_dimension_count > 0)
    IF in_reg.max_ext_dimension_count > 0 AND in_reg.plan_ref_domain IS NOT NULL AND in_reg.ext_dim_union_type_name IS NOT NULL THEN
        rel := (in_reg.table_name || '$ed')::name;
        sig := format('ed:%s:%s:%s:%s:%s', in_reg.correspondence, padj, in_reg.recorder_domain, in_reg.plan_ref_domain, in_reg.ext_dim_union_type_name);
        SELECT signature INTO old_sig FROM a_accounting_aux_relation WHERE register_type_id = in_reg.type_id AND rel_kind = 'ed';
        IF old_sig IS DISTINCT FROM sig OR to_regclass(format('%I.%I', current_schema(), rel)) IS NULL THEN
            EXECUTE format('DROP TABLE IF EXISTS %I.%I CASCADE', current_schema(), rel);
            cols := ARRAY['"period$" timestamp without time zone NOT NULL'];
            IF padj THEN cols := cols || '"period_adjustment$" integer NOT NULL DEFAULT 0'::text; END IF;
            cols := cols || format('"recorder$" %I.%I NOT NULL', current_schema(), in_reg.recorder_domain);
            cols := cols || '"rn$" integer NOT NULL'::text;
            IF in_reg.correspondence THEN cols := cols || '"correspond$" smallint NOT NULL'::text; END IF;
            cols := cols || format('"kind$" %I.%I NOT NULL', current_schema(), in_reg.plan_ref_domain);
            cols := cols || format('"val$" %I.%I', current_schema(), in_reg.ext_dim_union_type_name);
            EXECUTE format('CREATE TABLE %I.%I (%s)', current_schema(), rel, array_to_string(cols, ', '));
            EXECUTE format('REVOKE ALL ON TABLE %I.%I FROM PUBLIC, r1_runtime', current_schema(), rel);
            EXECUTE format('GRANT SELECT ON TABLE %I.%I TO r1_runtime', current_schema(), rel);
            EXECUTE format('CREATE UNIQUE INDEX %I ON %I.%I (%s)',
                format('acc_ed_%s_1', in_reg.hex), current_schema(), rel,
                '"period$"' || CASE WHEN padj THEN ', "period_adjustment$"' ELSE '' END ||
                ', "recorder$", "rn$", "kind$"' || CASE WHEN in_reg.correspondence THEN ', "correspond$"' ELSE '' END);
            EXECUTE format('CREATE INDEX %I ON %I.%I (%s)',
                format('acc_ed_%s_2', in_reg.hex), current_schema(), rel,
                '"recorder$", "rn$"' || CASE WHEN in_reg.correspondence THEN ', "correspond$"' ELSE '' END);
            EXECUTE format('CREATE INDEX %I ON %I.%I (%s)',
                format('acc_ed_%s_3', in_reg.hex), current_schema(), rel,
                '"val$", "kind$", "period$", "recorder$", "rn$"' ||
                CASE WHEN in_reg.correspondence THEN ', "correspond$"' ELSE '' END ||
                CASE WHEN padj THEN ', "period_adjustment$"' ELSE '' END);
            INSERT INTO a_accounting_aux_relation(register_type_id, rel_kind, rel_name, ext_count, signature)
            VALUES (in_reg.type_id, 'ed', rel, NULL, sig)
            ON CONFLICT (register_type_id, rel_kind) DO UPDATE SET rel_name = EXCLUDED.rel_name, signature = EXCLUDED.signature;
            out_recreated := true;
        END IF;
    ELSE
        DELETE FROM a_accounting_aux_relation WHERE register_type_id = in_reg.type_id AND rel_kind = 'ed';
        EXECUTE format('DROP TABLE IF EXISTS %I.%I CASCADE', current_schema(), in_reg.table_name || '$ed');
    END IF;

    -- 2. Totals tables R$at0 .. R$at{M}
    FOR k IN 0..in_reg.max_ext_dimension_count LOOP
        rel := (in_reg.table_name || '$at' || k)::name;
        sig := format('at%s:%s:%s:%s:%s', k, in_reg.coa_ref_domain, in_reg.enable_totals_splitting,
            in_reg.dimensions::text, in_reg.resources::text);
        SELECT signature INTO old_sig FROM a_accounting_aux_relation
         WHERE register_type_id = in_reg.type_id AND rel_kind = ('at' || k);
        IF old_sig IS DISTINCT FROM sig OR to_regclass(format('%I.%I', current_schema(), rel)) IS NULL THEN
            EXECUTE format('DROP TABLE IF EXISTS %I.%I CASCADE', current_schema(), rel);
            cols := ARRAY[
                '"period$" timestamp without time zone NOT NULL',
                format('"account$" %I.%I NOT NULL', current_schema(), in_reg.coa_ref_domain)
            ];
            key_cols := ARRAY['"period$"', '"account$"'];
            FOR dim IN SELECT value FROM jsonb_array_elements(in_reg.dimensions) LOOP
                cols := cols || format('%I %I.%I', dim->>'col', current_schema(), dim->>'type_name');
                key_cols := key_cols || format('%I', dim->>'col');
            END LOOP;
            IF k > 0 THEN
                FOR i IN 1..k LOOP
                    cols := cols || format('%I %I.%I', 'val' || i || '$', current_schema(), in_reg.ext_dim_union_type_name);
                    key_cols := key_cols || format('%I', 'val' || i || '$');
                END LOOP;
            END IF;
            IF in_reg.enable_totals_splitting THEN
                cols := cols || '"splitter$" integer NOT NULL DEFAULT 0'::text;
                key_cols := key_cols || '"splitter$"'::text;
            END IF;
            FOR res IN SELECT value FROM jsonb_array_elements(in_reg.resources) LOOP
                cols := cols || format('%I numeric(21, %s) NOT NULL DEFAULT 0', res->>'col', (res->>'precision')::int);
                cols := cols || format('%I numeric(21, %s) NOT NULL DEFAULT 0', regexp_replace(res->>'col', '[$]$', '') || '_turnover_dt$', (res->>'precision')::int);
                cols := cols || format('%I numeric(21, %s) NOT NULL DEFAULT 0', regexp_replace(res->>'col', '[$]$', '') || '_turnover_ct$', (res->>'precision')::int);
                cols := cols || format('%I numeric(21, %s) NOT NULL DEFAULT 0', regexp_replace(res->>'col', '[$]$', '') || '_turnover$', (res->>'precision')::int);
            END LOOP;
            EXECUTE format('CREATE TABLE %I.%I (%s)', current_schema(), rel, array_to_string(cols, ', '));
            EXECUTE format('ALTER TABLE %I.%I SET (fillfactor=75, autovacuum_vacuum_scale_factor=0.02, autovacuum_vacuum_threshold=500, autovacuum_analyze_scale_factor=0.02)', current_schema(), rel);
            EXECUTE format('REVOKE ALL ON TABLE %I.%I FROM PUBLIC, r1_runtime', current_schema(), rel);
            EXECUTE format('GRANT SELECT ON TABLE %I.%I TO r1_runtime', current_schema(), rel);
            IF cardinality(key_cols) <= 32 THEN
                EXECUTE format('CREATE UNIQUE INDEX %I ON %I.%I (%s) NULLS NOT DISTINCT',
                    format('acc_at%s_%s_u', k, in_reg.hex), current_schema(), rel, array_to_string(key_cols, ', '));
            END IF;
            EXECUTE format('CREATE INDEX %I ON %I.%I ("account$", "period$"%s)',
                format('acc_at%s_%s_ap', k, in_reg.hex), current_schema(), rel,
                CASE WHEN jsonb_array_length(in_reg.dimensions) > 30 THEN '' ELSE
                    coalesce((SELECT ', ' || string_agg(format('%I', d->>'col'), ', ') FROM jsonb_array_elements(in_reg.dimensions) d), '') END);
            EXECUTE format('CREATE INDEX %I ON %I.%I ("period$")',
                format('acc_at%s_%s_p', k, in_reg.hex), current_schema(), rel);
            INSERT INTO a_accounting_aux_relation(register_type_id, rel_kind, rel_name, ext_count, signature)
            VALUES (in_reg.type_id, 'at' || k, rel, k::smallint, sig)
            ON CONFLICT (register_type_id, rel_kind) DO UPDATE SET rel_name = EXCLUDED.rel_name, ext_count = EXCLUDED.ext_count, signature = EXCLUDED.signature;
            out_recreated := true;
        END IF;
    END LOOP;

    -- Drop stale AT tables beyond M
    FOR rel IN
        SELECT rel_name FROM a_accounting_aux_relation
         WHERE register_type_id = in_reg.type_id AND rel_kind ~ '^at[0-9]+$' AND ext_count > in_reg.max_ext_dimension_count
    LOOP
        EXECUTE format('DROP TABLE IF EXISTS %I.%I CASCADE', current_schema(), rel);
    END LOOP;
    DELETE FROM a_accounting_aux_relation
     WHERE register_type_id = in_reg.type_id AND rel_kind ~ '^at[0-9]+$' AND ext_count > in_reg.max_ext_dimension_count;

    -- 3. Correspondence totals table R$ct (only when correspondence = true)
    IF in_reg.correspondence THEN
        rel := (in_reg.table_name || '$ct')::name;
        sig := format('ct:%s:%s:%s:%s', in_reg.coa_ref_domain, in_reg.enable_totals_splitting,
            in_reg.dimensions::text, in_reg.resources::text);
        SELECT signature INTO old_sig FROM a_accounting_aux_relation WHERE register_type_id = in_reg.type_id AND rel_kind = 'ct';
        IF old_sig IS DISTINCT FROM sig OR to_regclass(format('%I.%I', current_schema(), rel)) IS NULL THEN
            EXECUTE format('DROP TABLE IF EXISTS %I.%I CASCADE', current_schema(), rel);
            cols := ARRAY[
                '"period$" timestamp without time zone NOT NULL',
                format('"account_dr$" %I.%I NOT NULL', current_schema(), in_reg.coa_ref_domain),
                format('"account_cr$" %I.%I NOT NULL', current_schema(), in_reg.coa_ref_domain)
            ];
            key_cols := ARRAY['"period$"', '"account_dr$"', '"account_cr$"'];
            ct_rev_cols := ARRAY['"period$"', '"account_cr$"', '"account_dr$"'];
            FOR dim IN SELECT value FROM jsonb_array_elements(in_reg.dimensions) LOOP
                IF (dim->>'balance')::boolean THEN
                    cols := cols || format('%I %I.%I', dim->>'col', current_schema(), dim->>'type_name');
                    key_cols := key_cols || format('%I', dim->>'col');
                    ct_rev_cols := ct_rev_cols || format('%I', dim->>'col');
                ELSE
                    cols := cols || format('%I %I.%I', dim->>'dr_col', current_schema(), dim->>'type_name');
                    cols := cols || format('%I %I.%I', dim->>'cr_col', current_schema(), dim->>'type_name');
                    key_cols := key_cols || format('%I', dim->>'dr_col') || format('%I', dim->>'cr_col');
                    ct_rev_cols := ct_rev_cols || format('%I', dim->>'cr_col') || format('%I', dim->>'dr_col');
                END IF;
            END LOOP;
            IF in_reg.enable_totals_splitting THEN
                cols := cols || '"splitter$" integer NOT NULL DEFAULT 0'::text;
                key_cols := key_cols || '"splitter$"'::text;
                ct_rev_cols := ct_rev_cols || '"splitter$"'::text;
            END IF;
            FOR res IN SELECT value FROM jsonb_array_elements(in_reg.resources) LOOP
                IF (res->>'balance')::boolean THEN
                    cols := cols || format('%I numeric(21, %s) NOT NULL DEFAULT 0', res->>'col', (res->>'precision')::int);
                ELSE
                    cols := cols || format('%I numeric(21, %s) NOT NULL DEFAULT 0', res->>'dr_col', (res->>'precision')::int);
                    cols := cols || format('%I numeric(21, %s) NOT NULL DEFAULT 0', res->>'cr_col', (res->>'precision')::int);
                END IF;
            END LOOP;
            EXECUTE format('CREATE TABLE %I.%I (%s)', current_schema(), rel, array_to_string(cols, ', '));
            EXECUTE format('ALTER TABLE %I.%I SET (fillfactor=75, autovacuum_vacuum_scale_factor=0.02, autovacuum_vacuum_threshold=500, autovacuum_analyze_scale_factor=0.02)', current_schema(), rel);
            EXECUTE format('REVOKE ALL ON TABLE %I.%I FROM PUBLIC, r1_runtime', current_schema(), rel);
            EXECUTE format('GRANT SELECT ON TABLE %I.%I TO r1_runtime', current_schema(), rel);
            IF cardinality(key_cols) <= 32 THEN
                EXECUTE format('CREATE UNIQUE INDEX %I ON %I.%I (%s) NULLS NOT DISTINCT',
                    format('acc_ct_%s_u', in_reg.hex), current_schema(), rel, array_to_string(key_cols, ', '));
            END IF;
            EXECUTE format('CREATE INDEX %I ON %I.%I (%s)',
                format('acc_ct_%s_rev', in_reg.hex), current_schema(), rel,
                array_to_string(CASE WHEN cardinality(ct_rev_cols)>32 THEN ct_rev_cols[1:3] ELSE ct_rev_cols END, ', '));
            EXECUTE format('CREATE INDEX %I ON %I.%I ("period$")',
                format('acc_ct_%s_p', in_reg.hex), current_schema(), rel);
            INSERT INTO a_accounting_aux_relation(register_type_id, rel_kind, rel_name, ext_count, signature)
            VALUES (in_reg.type_id, 'ct', rel, NULL, sig)
            ON CONFLICT (register_type_id, rel_kind) DO UPDATE SET rel_name = EXCLUDED.rel_name, signature = EXCLUDED.signature;
            out_recreated := true;
        END IF;
    ELSE
        DELETE FROM a_accounting_aux_relation WHERE register_type_id = in_reg.type_id AND rel_kind = 'ct';
        EXECUTE format('DROP TABLE IF EXISTS %I.%I CASCADE', current_schema(), in_reg.table_name || '$ct');
    END IF;
    -- Old wide tables enforced uniqueness on just the partition number.
    -- A partition can now hold many keys. Retire only that generated
    -- partial index, retaining all tables, their contents and dependent views.
    IF in_reg.enable_totals_splitting THEN
        FOR partition_index IN
            SELECT idx.relname
            FROM a_accounting_aux_relation aux
            JOIN pg_class t ON t.relnamespace=current_schema()::regnamespace AND t.relname=aux.rel_name
            JOIN pg_index ix ON ix.indrelid=t.oid
            JOIN pg_class idx ON idx.oid=ix.indexrelid
                AND idx.relname=format('acc_%s_%s_split',aux.rel_kind,in_reg.hex)
            JOIN pg_attribute att ON att.attrelid=t.oid AND att.attnum=ix.indkey[0]
            WHERE aux.register_type_id=in_reg.type_id AND aux.rel_kind ~ '^(at[0-9]+|ct)$'
              AND ix.indisunique AND ix.indnatts=1 AND att.attname='splitter$'
              AND replace(pg_get_expr(ix.indpred,ix.indrelid),'"','')='(splitter$ <> 0)'
        LOOP
            EXECUTE format('DROP INDEX %I.%I',current_schema(),partition_index);
        END LOOP;
    END IF;
END;
$$;
REVOKE ALL ON PROCEDURE a_accounting_publish_register_tables_one(a_accounting_register_binding, boolean) FROM PUBLIC, r1_runtime;

-- Catalogue types can change in place without a new column or a new type name.
CREATE TABLE IF NOT EXISTS a_accounting_published_layout (
    type_id text PRIMARY KEY,
    layout jsonb NOT NULL
);
REVOKE ALL ON TABLE a_accounting_published_layout FROM PUBLIC, r1_runtime;

CREATE OR REPLACE FUNCTION a_accounting_layout(reg a_accounting_register_binding)
RETURNS jsonb LANGUAGE plpgsql STABLE AS $$
DECLARE
    kinds jsonb;
    fields jsonb;
BEGIN
    IF reg.max_ext_dimension_count > 0 THEN
        EXECUTE format(
            'SELECT jsonb_object_agg(p."ref$"::text, jsonb_build_array('
            'p."type$", t.typ, t.t_typ, t.reference_type_ids, d.typbasetype, d.typtypmod)) '
            'FROM %I.%I p LEFT JOIN a_type_map t ON t.id=p."type$"::text '
            'LEFT JOIN pg_catalog.pg_type d ON d.oid=t.type_oid '
            'WHERE EXISTS (SELECT FROM a_accounting_account_ext_dim e WHERE e.coa_type_id=$1 AND e.kind_ref=p."ref$")',
            current_schema(), reg.plan_table)
        INTO kinds USING reg.coa_type_id;
    END IF;
    SELECT jsonb_agg(jsonb_build_array(t.id, t.reference_type_ids, a.attname, a.atttypid, a.atttypmod, d.typbasetype, d.typtypmod)
                     ORDER BY t.id, a.attnum)
      INTO fields
      FROM a_type_map t
      JOIN pg_catalog.pg_type typ ON typ.oid=t.type_oid
      JOIN pg_catalog.pg_attribute a ON a.attrelid=typ.typrelid AND a.attnum>0 AND NOT a.attisdropped
      JOIN pg_catalog.pg_type d ON d.oid=a.atttypid
     WHERE t.id IN (reg.type_id, reg.ext_dim_union_type_id);
    -- Earlier versions omitted one-sided postings from CT. Invalidate the
    -- affected registers once, without replacing any physical relation.
    RETURN jsonb_build_object('binding', reg, 'kinds', kinds, 'fields', fields, 'sparse_flags', true)
        || CASE WHEN reg.correspondence THEN '{"ct_empty_sides":true}'::jsonb ELSE '{}'::jsonb END;
END;
$$;
REVOKE ALL ON FUNCTION a_accounting_layout(a_accounting_register_binding) FROM PUBLIC, r1_runtime;

DROP PROCEDURE IF EXISTS a_call_conf_publish_accounting_tables();
CREATE OR REPLACE PROCEDURE a_call_conf_publish_accounting_tables(in_types jsonb)
LANGUAGE plpgsql AS $$
DECLARE
    store jsonb;
    kv record;
    reg a_accounting_register_binding%ROWTYPE;
    recreated boolean;
    changed_charts text[];
    layout_now jsonb;
    sparse_ddl text;
    stale record;
BEGIN
    SELECT bindings INTO store FROM a_accounting_binding_store WHERE id = 1;
    store := coalesce(store, '{"coa":{},"register":{}}'::jsonb);

    CALL a_publish_accounting_documents(store->'document',in_types);

    -- Sync COA bindings
    DELETE FROM a_accounting_coa_binding c
     WHERE NOT (coalesce(store->'coa', '{}'::jsonb) ? c.coa_type_id);
    FOR kv IN SELECT key, value FROM jsonb_each(coalesce(store->'coa', '{}'::jsonb)) LOOP
        INSERT INTO a_accounting_coa_binding (
            coa_type_id, table_name, ref_domain, code_mask, auto_order_by_code, order_length,
            max_ext_dimension_count, plan_type_id, plan_table, plan_ref_domain,
            ext_dim_field, ext_dim_kind_field, ext_dim_to_field, accounting_flags, ext_dimension_accounting_flags
        ) VALUES (
            kv.value->>'type_id', kv.value->>'table_name', kv.value->>'ref_domain',
            coalesce(kv.value->>'code_mask', ''), coalesce((kv.value->>'auto_order_by_code')::boolean, true),
            coalesce((kv.value->>'order_length')::int, 10), coalesce((kv.value->>'max_ext_dimension_count')::int, 0),
            kv.value->>'plan_type_id', kv.value->>'plan_table', kv.value->>'plan_ref_domain',
            kv.value->>'ext_dim_field', kv.value->>'ext_dim_kind_field', kv.value->>'ext_dim_to_field',
            coalesce(kv.value->'accounting_flags', '[]'::jsonb),
            coalesce(kv.value->'ext_dimension_accounting_flags', '[]'::jsonb)
        )
        ON CONFLICT (coa_type_id) DO UPDATE SET
            table_name = EXCLUDED.table_name,
            ref_domain = EXCLUDED.ref_domain,
            code_mask = EXCLUDED.code_mask,
            auto_order_by_code = EXCLUDED.auto_order_by_code,
            order_length = EXCLUDED.order_length,
            max_ext_dimension_count = EXCLUDED.max_ext_dimension_count,
            plan_type_id = EXCLUDED.plan_type_id,
            plan_table = EXCLUDED.plan_table,
            plan_ref_domain = EXCLUDED.plan_ref_domain,
            ext_dim_field = EXCLUDED.ext_dim_field,
            ext_dim_kind_field = EXCLUDED.ext_dim_kind_field,
            ext_dim_to_field = EXCLUDED.ext_dim_to_field,
            accounting_flags = EXCLUDED.accounting_flags,
            ext_dimension_accounting_flags = EXCLUDED.ext_dimension_accounting_flags;
    END LOOP;

    -- Compare the effective rows before replacing the caches. A change in the
    -- defaults alone need not change an account that has been edited by a user.
    CREATE TEMP TABLE accounting_previous_accounts ON COMMIT DROP AS
        SELECT coa_type_id, account_ref, off_balance, flags FROM a_accounting_account_meta;
    CREATE TEMP TABLE accounting_previous_slots ON COMMIT DROP AS
        SELECT * FROM a_accounting_account_ext_dim;
    -- Clean & sync COA caches
    DELETE FROM a_accounting_account_ext_dim e
     WHERE NOT EXISTS (SELECT FROM a_accounting_coa_binding b WHERE b.coa_type_id = e.coa_type_id);
    DELETE FROM a_accounting_account_meta m
     WHERE NOT EXISTS (SELECT FROM a_accounting_coa_binding b WHERE b.coa_type_id = m.coa_type_id);
    FOR kv IN SELECT coa_type_id FROM a_accounting_coa_binding ORDER BY coa_type_id LOOP
        CALL a_accounting_sync_coa_table(kv.coa_type_id);
    END LOOP;

    SELECT ARRAY(
        SELECT coalesce(m.coa_type_id, p.coa_type_id)
          FROM pg_temp.accounting_previous_accounts p
          FULL JOIN a_accounting_account_meta m USING (coa_type_id, account_ref)
         WHERE (p.off_balance, p.flags) IS DISTINCT FROM (m.off_balance, m.flags)
        UNION
        SELECT coalesce(e.coa_type_id, s.coa_type_id)
          FROM pg_temp.accounting_previous_slots s
          FULL JOIN a_accounting_account_ext_dim e USING (coa_type_id, account_ref, line_no)
         WHERE (s.kind_ref, s.turnovers_only, s.flags) IS DISTINCT FROM (e.kind_ref, e.turnovers_only, e.flags)
    ) INTO changed_charts;
    DROP TABLE pg_temp.accounting_previous_accounts, pg_temp.accounting_previous_slots;
    DELETE FROM a_accounting_published_layout l
     WHERE NOT (coalesce(store->'register', '{}'::jsonb) ? l.type_id);

    FOR reg IN SELECT * FROM a_accounting_register_binding b WHERE NOT (store->'register' ? b.type_id)
    LOOP
        CALL a_accounting_prepare_key_table(reg,true);
    END LOOP;

    -- Clean stale register auxiliary relations before updating bindings
    FOR stale IN
        SELECT r.rel_name FROM a_accounting_aux_relation r
         WHERE NOT (coalesce(store->'register', '{}'::jsonb) ? r.register_type_id)
    LOOP
        EXECUTE format('DROP TABLE IF EXISTS %I.%I CASCADE', current_schema(), stale.rel_name);
    END LOOP;
    DELETE FROM a_accounting_aux_relation r
     WHERE NOT (coalesce(store->'register', '{}'::jsonb) ? r.register_type_id);
    DELETE FROM a_accounting_register_options o
     WHERE NOT (coalesce(store->'register', '{}'::jsonb) ? o.type_id);
    DELETE FROM a_accounting_register_binding b
     WHERE NOT (coalesce(store->'register', '{}'::jsonb) ? b.type_id);

    FOR kv IN SELECT key, value FROM jsonb_each(coalesce(store->'register', '{}'::jsonb)) LOOP
        INSERT INTO a_accounting_register_binding (
            type_id, hex, table_name, coa_type_id, coa_table, coa_ref_domain,
            plan_type_id, plan_table, plan_ref_domain, ext_dim_union_type_id, ext_dim_union_type_name,
            recorder_domain, correspondence, period_adjustment_length, max_ext_dimension_count,
            enable_totals_splitting, dimensions, resources, ext_slots_dr, ext_slots_cr, ext_slots_single
        ) VALUES (
            kv.value->>'type_id', kv.value->>'hex', kv.value->>'table_name',
            kv.value->>'coa_type_id', kv.value->>'coa_table', kv.value->>'coa_ref_domain',
            kv.value->>'plan_type_id', kv.value->>'plan_table', kv.value->>'plan_ref_domain',
            kv.value->>'ext_dim_union_type_id', kv.value->>'ext_dim_union_type_name',
            kv.value->>'recorder_domain', (kv.value->>'correspondence')::boolean,
            coalesce((kv.value->>'period_adjustment_length')::int, 0),
            coalesce((kv.value->>'max_ext_dimension_count')::int, 0),
            coalesce((kv.value->>'enable_totals_splitting')::boolean, false),
            coalesce(kv.value->'dimensions', '[]'::jsonb),
            coalesce(kv.value->'resources', '[]'::jsonb),
            coalesce(kv.value->'ext_slots_dr', '[]'::jsonb),
            coalesce(kv.value->'ext_slots_cr', '[]'::jsonb),
            coalesce(kv.value->'ext_slots_single', '[]'::jsonb)
        )
        ON CONFLICT (type_id) DO UPDATE SET
            hex = EXCLUDED.hex,
            table_name = EXCLUDED.table_name,
            coa_type_id = EXCLUDED.coa_type_id,
            coa_table = EXCLUDED.coa_table,
            coa_ref_domain = EXCLUDED.coa_ref_domain,
            plan_type_id = EXCLUDED.plan_type_id,
            plan_table = EXCLUDED.plan_table,
            plan_ref_domain = EXCLUDED.plan_ref_domain,
            ext_dim_union_type_id = EXCLUDED.ext_dim_union_type_id,
            ext_dim_union_type_name = EXCLUDED.ext_dim_union_type_name,
            recorder_domain = EXCLUDED.recorder_domain,
            correspondence = EXCLUDED.correspondence,
            period_adjustment_length = EXCLUDED.period_adjustment_length,
            max_ext_dimension_count = EXCLUDED.max_ext_dimension_count,
            enable_totals_splitting = EXCLUDED.enable_totals_splitting,
            dimensions = EXCLUDED.dimensions,
            resources = EXCLUDED.resources,
            ext_slots_dr = EXCLUDED.ext_slots_dr,
            ext_slots_cr = EXCLUDED.ext_slots_cr,
            ext_slots_single = EXCLUDED.ext_slots_single;

        INSERT INTO a_accounting_register_options(type_id) VALUES (kv.value->>'type_id') ON CONFLICT (type_id) DO NOTHING;
    END LOOP;

    FOR reg IN SELECT * FROM a_accounting_register_binding ORDER BY type_id LOOP
        -- Upgrade the former NOT NULL storage without rebuilding the registry.
        SELECT string_agg(format('ALTER COLUMN %I DROP NOT NULL', a.attname), ', ' ORDER BY a.attnum)
          INTO sparse_ddl
          FROM pg_catalog.pg_attribute a
         WHERE a.attrelid=format('%I.%I',current_schema(),reg.table_name)::regclass
           AND a.attnum>0 AND NOT a.attisdropped AND a.attnotnull
           AND a.attname::text=ANY(a_accounting_sparse_columns(to_jsonb(reg)));
        IF sparse_ddl IS NOT NULL THEN
            EXECUTE format('ALTER TABLE %I.%I %s', current_schema(), reg.table_name, sparse_ddl);
        END IF;
        CALL a_accounting_prepare_key_table(reg,reg.max_ext_dimension_count=0);
        layout_now := a_accounting_layout(reg);
        CALL a_accounting_publish_register_tables_one(reg, recreated);
        IF recreated OR sparse_ddl IS NOT NULL OR reg.coa_type_id = ANY(changed_charts) OR NOT EXISTS (
            SELECT 1 FROM a_accounting_published_layout WHERE type_id=reg.type_id AND layout=layout_now
        ) THEN
            -- Existing load-mode rows can have an empty optional dimension.
            -- Check every stored side before moving any value to another slot.
            EXECUTE format('CALL %I.a_accounting_validate_and_normalize_rows($1,NULL::%I.%I[],true,true)',
                current_schema(),current_schema(),reg.table_name) USING reg.type_id;
            INSERT INTO a_accounting_published_layout(type_id, layout) VALUES (reg.type_id, layout_now)
            ON CONFLICT (type_id) DO UPDATE SET layout=EXCLUDED.layout;
            UPDATE a_accounting_register_options SET needs_full_rebuild = true WHERE type_id = reg.type_id;
        END IF;
    END LOOP;
END;
$$;
REVOKE ALL ON PROCEDURE a_call_conf_publish_accounting_tables(jsonb) FROM PUBLIC, r1_runtime;

-- Wide keys use an ED hash per side in PostgreSQL. The table can
-- accommodate the declared number of columns even when a particular row
-- cannot fit in a page. Measure the packed row with the reference storage
-- types (bytea for RRef, UTF-16 for mvarchar). Only the size is used here.
CREATE OR REPLACE FUNCTION a_accounting_string_storage(s text)
RETURNS bytea LANGUAGE sql IMMUTABLE STRICT AS $$
    SELECT decode(repeat('0000', length(s) + length(regexp_replace(s, E'[^\U00010000-\U0010FFFF]', '', 'g'))), 'hex')
$$;
REVOKE ALL ON FUNCTION a_accounting_string_storage(text) FROM PUBLIC, r1_runtime;

CREATE OR REPLACE PROCEDURE a_accounting_check_row_size(
    reg a_accounting_register_binding, records anyarray, published boolean
) LANGUAGE plpgsql AS $$
DECLARE
    slots jsonb := reg.ext_slots_single || reg.ext_slots_dr || reg.ext_slots_cr;
    columns text[] := a_accounting_slot_columns(to_jsonb(reg));
    sides integer := CASE WHEN reg.correspondence THEN 2 ELSE 1 END;
    branches text[];
    refs integer;
    fields text[] := '{}';
    source text;
    gate text;
    attr record;
    slot jsonb;
    v text;
    item text;
    expression text;
    query text;
    problem integer;
BEGIN
    IF reg.max_ext_dimension_count = 0 THEN RETURN; END IF;
    SELECT array_agg(f.field_id ORDER BY f.attnum),
           coalesce(max(cardinality(t.reference_type_ids)) FILTER (WHERE f.field_id='r'), 0)
      INTO branches, refs FROM a_type_field_map f JOIN a_type_map t ON t.id=f.field_type_id
     WHERE f.owner_id=reg.ext_dim_union_type_id;
    IF 2 + reg.enable_totals_splitting::integer + jsonb_array_length(reg.dimensions) +
       reg.max_ext_dimension_count * (cardinality(branches) + (refs>1)::integer +
          (cardinality(branches)>1 OR refs>1)::integer) <= 32 THEN RETURN; END IF;
    FOR attr IN
        SELECT f.field_name AS col, t.t_typ, t.typ, cardinality(t.reference_type_ids) AS count_refs
          FROM a_type_field_map f JOIN a_type_map t ON t.id=f.field_type_id
         WHERE f.owner_id=reg.type_id AND f.field_name <> ALL(columns)
         ORDER BY CASE f.field_name WHEN 'period$' THEN 1 WHEN 'period_adjustment$' THEN 2
             WHEN 'recorder$' THEN 3 WHEN 'rn$' THEN 4 WHEN 'active$' THEN 5 ELSE 6 END, f.attnum
    LOOP
        source := format('r.%I', attr.col);

        expression := CASE
            WHEN attr.t_typ IN ('f','u') THEN format('uuid_send(%s::uuid)',source)
            WHEN attr.typ='md_number' THEN source || '::numeric'
            WHEN attr.typ='md_string' THEN format('a_accounting_string_storage(%s::text)',source)
            WHEN attr.col='record_type$' THEN 'false'
            ELSE source END;
        IF attr.count_refs>1 THEN fields := array_append(fields, 'decode(''00000000'',''hex'')'); END IF;
        fields := array_append(fields, expression);
    END LOOP;
    FOR slot IN SELECT value FROM jsonb_array_elements(slots) LOOP
        source := format('r.%I',slot->>'kind_col');
        v := format('(r.%I)',slot->>'val_col');
        gate := source || ' IS NOT NULL';
        IF cardinality(branches)>1 OR refs>1 THEN
            fields := array_append(fields, format('CASE WHEN %s THEN decode(''00'',''hex'') END',gate));
        END IF;
        FOREACH item IN ARRAY ARRAY['b','n','t','s','r'] LOOP
            IF NOT item=ANY(branches) THEN CONTINUE; END IF;
            IF item='r' AND refs>1 THEN
                fields := array_append(fields, format('CASE WHEN %s THEN decode(''00000000'',''hex'') END',gate));
            END IF;
            expression := CASE item
                WHEN 'r' THEN format('uuid_send(coalesce(%s.r::uuid,''00000000-0000-0000-0000-000000000000''::uuid))',v)
                WHEN 's' THEN format('a_accounting_string_storage(coalesce(%s.s::text,''''))',v)
                WHEN 't' THEN format('coalesce(%s.t::timestamp,timestamp ''0001-01-01'')',v)
                WHEN 'b' THEN 'false'
                WHEN 'n' THEN format('coalesce(%s.n::numeric,0)',v) END;
            fields := array_append(fields, format('CASE WHEN %s THEN %s END',gate,expression));
        END LOOP;
        fields := array_append(fields, format('uuid_send(%s::uuid)',source));
    END LOOP;
    -- Reserve the three base-10000 digits of a signed 32-bit ED hash.
    FOR i IN 1..sides LOOP fields := array_append(fields, '2147483647::numeric'); END LOOP;
    query := format('SELECT bytes FROM (SELECT pg_column_size(ROW(%s)) bytes FROM %s r) widths '
        'WHERE bytes > 8160 LIMIT 1', array_to_string(fields,','),
        CASE WHEN published THEN format('%I.%I',current_schema(),reg.table_name) ELSE 'unnest($1)' END);
    EXECUTE query INTO problem USING records;
    IF problem IS NOT NULL THEN
        RAISE EXCEPTION USING ERRCODE='54000', MESSAGE=format(
            'Accounting row is too big: size %s, maximum size 8160', ((problem+7)/8)*8);
    END IF;
END;
$$;
REVOKE ALL ON PROCEDURE a_accounting_check_row_size(a_accounting_register_binding, anyarray, boolean) FROM PUBLIC, r1_runtime;

-- Set-based validation and ExtDimensions slot normalization to match account's ExtDimensionTypes._LineNo.
CREATE OR REPLACE PROCEDURE a_accounting_validate_and_normalize_rows(
    in_type_id text,
    INOUT records anyarray,
    in_load_mode boolean,
    published boolean DEFAULT false
) LANGUAGE plpgsql AS $$
DECLARE
    reg a_accounting_register_binding%ROWTYPE;
    dim jsonb;
    res jsonb;
    flag_name text;
    bad_padj integer;
    bad_msg text;
    found_bad boolean;
    non_empty_pred text;
    side_idx integer;
    acc_col text;
    slots_arr jsonb;
    empty_coa_uuid uuid;
    empty_plan_uuid uuid;
    rel_txt text; overrides jsonb;
    max_padj bigint;
    required_col name;
    enabled_side text;
    trusted_input boolean;
    mixed_activity boolean;
    group_columns text;
    imbalanced text;
BEGIN
    SELECT * INTO STRICT reg FROM a_accounting_register_binding WHERE type_id = in_type_id;
    empty_coa_uuid := a_accounting_empty_uuid(reg.coa_type_id);
    IF reg.plan_type_id IS NOT NULL THEN empty_plan_uuid := a_accounting_empty_uuid(reg.plan_type_id); END IF;

    trusted_input:=in_load_mode IS TRUE AND NOT published;
    rel_txt:=CASE WHEN published THEN format('%I.%I',current_schema(),reg.table_name) ELSE 'unnest($1)' END;
    EXECUTE format('SELECT EXISTS (SELECT FROM %1$s WHERE "period$" IS NULL OR "period$"=timestamp ''0001-01-01''), '
        'EXISTS (SELECT FROM %1$s GROUP BY "recorder$" HAVING bool_and("active$") IS DISTINCT FROM bool_or("active$"))',
        rel_txt) INTO found_bad, mixed_activity USING records;
    IF found_bad THEN RAISE EXCEPTION 'Period cannot be empty!'; END IF;
    IF mixed_activity THEN RAISE EXCEPTION 'The Active flags of the records do not match'; END IF;

    -- 1. Validate period_adjustment$ range when configured
    IF reg.period_adjustment_length > 0 THEN
        max_padj := power(10::numeric, reg.period_adjustment_length)::bigint;
        bad_padj := NULL;
        EXECUTE format(
            'SELECT coalesce("period_adjustment$", 0) FROM %s '
            'WHERE coalesce("period_adjustment$", 0) < 0 OR coalesce("period_adjustment$", 0) >= $2 '
            'ORDER BY "rn$" LIMIT 1',
            rel_txt
        ) INTO bad_padj USING records,max_padj;
        IF bad_padj IS NOT NULL THEN
            RAISE EXCEPTION 'Invalid period_adjustment$ value % (allowed 0..%)', bad_padj, max_padj - 1;
        END IF;
    END IF;

    -- 2. Set-based account presence, COA lookup, and balance/off-balance checks
    IF trusted_input AND NOT reg.correspondence THEN
        EXECUTE format('SELECT ''Record is invalid! Invalid RecordType'' FROM %s '
            'WHERE "record_type$" IS NULL OR "record_type$"::smallint NOT IN (0,1) LIMIT 1', rel_txt) INTO bad_msg USING records;
    ELSIF trusted_input THEN
        bad_msg := NULL;
    ELSIF reg.correspondence THEN
        EXECUTE format(
            'WITH acc AS ('
            '  SELECT r."rn$", '
            '    NULLIF(r."account_dr$"::uuid, $2) AS dr_id, '
            '    NULLIF(r."account_cr$"::uuid, $2) AS cr_id, '
            '    md.account_ref AS md_found, md.off_balance AS md_off, '
            '    mc.account_ref AS mc_found, mc.off_balance AS mc_off '
            '  FROM %s r '
            '  LEFT JOIN a_accounting_account_meta md ON md.coa_type_id = $3 AND md.account_ref = NULLIF(r."account_dr$"::uuid, $2) '
            '  LEFT JOIN a_accounting_account_meta mc ON mc.coa_type_id = $3 AND mc.account_ref = NULLIF(r."account_cr$"::uuid, $2) '
            ') '
            'SELECT CASE '
            '  WHEN dr_id IS NULL AND cr_id IS NULL THEN ''Record is invalid! Debit and credit accounts are missing'' '
            '  WHEN dr_id IS NOT NULL AND md_found IS NULL THEN ''Debit account not found in Chart of Accounts'' '
            '  WHEN cr_id IS NOT NULL AND mc_found IS NULL THEN ''Credit account not found in Chart of Accounts'' '
            '  WHEN dr_id IS NOT NULL AND cr_id IS NULL AND NOT md_off THEN ''Record is invalid! Credit account is missing'' '
            '  WHEN cr_id IS NOT NULL AND dr_id IS NULL AND NOT mc_off THEN ''Record is invalid! Debit account is missing'' '
            '  WHEN dr_id IS NOT NULL AND cr_id IS NOT NULL AND md_off IS DISTINCT FROM mc_off THEN ''Record is invalid! Postings between balance and off-balance accounts'' '
            'END AS msg '
            'FROM acc WHERE ('
            '  (dr_id IS NULL AND cr_id IS NULL) OR '
            '  (dr_id IS NOT NULL AND md_found IS NULL) OR '
            '  (cr_id IS NOT NULL AND mc_found IS NULL) OR '
            '  (dr_id IS NOT NULL AND cr_id IS NULL AND NOT md_off) OR '
            '  (cr_id IS NOT NULL AND dr_id IS NULL AND NOT mc_off) OR '
            '  (dr_id IS NOT NULL AND cr_id IS NOT NULL AND md_off IS DISTINCT FROM mc_off)'
            ') ORDER BY "rn$" LIMIT 1',
            rel_txt
        ) INTO bad_msg USING records,empty_coa_uuid, reg.coa_type_id;
    ELSE
        EXECUTE format(
            'WITH acc AS ('
            '  SELECT r."rn$", NULLIF(r."account$"::uuid, $2) AS acc_id, '
            '    r."record_type$"::smallint AS rec_type, m.account_ref AS m_found '
            '  FROM %s r '
            '  LEFT JOIN a_accounting_account_meta m ON m.coa_type_id = $3 AND m.account_ref = NULLIF(r."account$"::uuid, $2) '
            ') '
            'SELECT CASE '
            '  WHEN acc_id IS NULL THEN ''Record is invalid! Account is missing'' '
            '  WHEN m_found IS NULL THEN ''Account not found in Chart of Accounts'' '
            '  WHEN rec_type IS NULL OR rec_type NOT IN (0, 1) THEN ''Record is invalid! Invalid RecordType'' '
            'END AS msg '
            'FROM acc WHERE acc_id IS NULL OR m_found IS NULL OR rec_type IS NULL OR rec_type NOT IN (0, 1) '
            'ORDER BY "rn$" LIMIT 1',
            rel_txt
        ) INTO bad_msg USING records,empty_coa_uuid, reg.coa_type_id;
    END IF;
    IF bad_msg IS NOT NULL THEN
        RAISE EXCEPTION '%', bad_msg;
    END IF;

    -- 3. Check the requested kinds before dimensions and resources.
    IF reg.max_ext_dimension_count > 0 THEN
        FOR side_idx IN 1..(CASE WHEN reg.correspondence THEN 2 ELSE 1 END) LOOP
            IF NOT reg.correspondence THEN
                acc_col := 'account$'; slots_arr := reg.ext_slots_single;
            ELSIF side_idx = 1 THEN
                acc_col := 'account_dr$'; slots_arr := reg.ext_slots_dr;
            ELSE
                acc_col := 'account_cr$'; slots_arr := reg.ext_slots_cr;
            END IF;

            EXECUTE format(
                'SELECT problem FROM ('
                'SELECT r."rn$", v.pos, CASE '
                'WHEN NOT $5 AND NULLIF(r.%1$I::uuid, $2) IS NULL THEN ''Extra dimensions on empty account side must be empty!'' '
                'WHEN NULLIF(v.kind, $3) IS NULL THEN ''Extra dimension value cannot be set when kind is empty'' '
                'WHEN count(*) OVER (PARTITION BY r."recorder$", r."rn$", v.kind) > 1 THEN ''Duplicate extra dimension type in accounting record'' '
                -- Only loads may carry keys outside the receiving account.
                -- Where the kind exists its union branch must still agree.
                'WHEN $5 AND e.kind_ref IS NULL AND t.id IS NULL THEN NULL '
                'WHEN (NOT $5 AND e.kind_ref IS NULL) OR t.id IS NULL THEN format(''The extra dimension type "%%s" doesn''''t exist for this record!'', '
                    'coalesce(nullif(p."description$"::text, ''''), v.kind::text)) '
                'WHEN NOT a_accounting_val_type_matches(to_jsonb(v.val), t.typ, t.t_typ, t.id, t.reference_type_ids) '
                    'THEN format(''Extra dimension value does not match type of "%%s"'', coalesce(nullif(p."description$"::text, ''''), v.kind::text)) '
                'END problem '
                'FROM %2$s r '
                'CROSS JOIN LATERAL (SELECT *, row_number() OVER () pos FROM (VALUES %3$s) slots(kind,val)) v '
                'LEFT JOIN a_accounting_account_ext_dim e ON e.coa_type_id = $4 AND e.account_ref = r.%1$I::uuid AND e.kind_ref = v.kind '
                'LEFT JOIN %4$I.%5$I p ON p."ref$" = v.kind '
                'LEFT JOIN a_type_map t ON t.id = p."type$"::text '
                'WHERE NULLIF(v.kind, $3) IS NOT NULL OR NOT (v.val IS NULL)'
                ') issues WHERE problem IS NOT NULL ORDER BY "rn$", pos LIMIT 1',
                acc_col, rel_txt, a_accounting_slot_values(slots_arr), current_schema(), reg.plan_table
            ) INTO bad_msg USING records,empty_coa_uuid, empty_plan_uuid, reg.coa_type_id, trusted_input;
            IF bad_msg IS NOT NULL THEN
                RAISE EXCEPTION USING MESSAGE = a_message_wire('e', bad_msg);
            END IF;
        END LOOP;
    END IF;

    -- 4. Type-aware checks on dimensions and resources (accounting flags + absent side)
    FOR dim IN SELECT value FROM jsonb_array_elements(reg.dimensions) LOOP
        flag_name := NULLIF(dim ->> 'accounting_flag', '');
        IF in_load_mode IS NOT TRUE AND (dim->>'deny_incomplete_values')::boolean IS TRUE THEN
            -- Only a side enabled for the given account can require a value.
            FOR side_idx IN 1..(CASE WHEN reg.correspondence AND NOT (dim->>'balance')::boolean THEN 2 ELSE 1 END) LOOP
                required_col := CASE WHEN NOT reg.correspondence OR (dim->>'balance')::boolean THEN dim->>'col'
                                     WHEN side_idx=1 THEN dim->>'dr_col' ELSE dim->>'cr_col' END;
                enabled_side := 'true';
                IF NOT reg.correspondence AND flag_name IS NOT NULL
                    OR reg.correspondence AND NOT (dim->>'balance')::boolean THEN
                    acc_col := CASE WHEN NOT reg.correspondence THEN 'account$'
                                    WHEN side_idx=1 THEN 'account_dr$' ELSE 'account_cr$' END;
                    enabled_side := format(
                        'EXISTS (SELECT FROM a_accounting_account_meta m WHERE m.coa_type_id=$2 '
                        'AND m.account_ref=r.%I AND ($3 IS NULL OR (m.flags->>$3)::boolean))', acc_col);
                END IF;
                SELECT a_register_dimension_filled(f.field_type_typ, f.field_type_id, format('r.%I',f.field_name))
                  INTO STRICT non_empty_pred FROM a_type_field_map f
                 WHERE f.owner_id=reg.type_id AND f.field_name=required_col;
                EXECUTE format('SELECT EXISTS (SELECT FROM %s r WHERE (%s) AND (%s) IS NOT TRUE)',
                    rel_txt, enabled_side, non_empty_pred) INTO found_bad USING records,reg.coa_type_id, flag_name;
                IF found_bad THEN RAISE EXCEPTION 'Field "%" cannot be empty', required_col; END IF;
            END LOOP;
        END IF;
        IF trusted_input THEN CONTINUE; END IF;
        IF reg.correspondence AND (dim ->> 'balance')::boolean AND flag_name IS NULL THEN CONTINUE; END IF;
        IF reg.correspondence THEN
            IF (dim ->> 'balance')::boolean THEN CONTINUE; END IF;
            found_bad := false;
            non_empty_pred := a_accounting_non_empty_expr(current_schema(), reg.table_name, dim ->> 'dr_col', 'r');
            EXECUTE format(
                'SELECT true FROM %s r '
                'LEFT JOIN a_accounting_account_meta m ON m.coa_type_id = $3 AND m.account_ref = NULLIF(r."account_dr$"::uuid, $2) '
                'WHERE (NULLIF(r."account_dr$"::uuid, $2) IS NULL%s) AND (%s) LIMIT 1',
                rel_txt,
                CASE WHEN flag_name IS NOT NULL THEN format(' OR coalesce((m.flags ->> %L)::boolean, false) IS NOT TRUE', flag_name) ELSE '' END,
                non_empty_pred
            ) INTO found_bad USING records,empty_coa_uuid, reg.coa_type_id;
            IF coalesce(found_bad, false) THEN RAISE EXCEPTION 'Field "%" must be empty!', dim ->> 'dr_col'; END IF;

            found_bad := false;
            non_empty_pred := a_accounting_non_empty_expr(current_schema(), reg.table_name, dim ->> 'cr_col', 'r');
            EXECUTE format(
                'SELECT true FROM %s r '
                'LEFT JOIN a_accounting_account_meta m ON m.coa_type_id = $3 AND m.account_ref = NULLIF(r."account_cr$"::uuid, $2) '
                'WHERE (NULLIF(r."account_cr$"::uuid, $2) IS NULL%s) AND (%s) LIMIT 1',
                rel_txt,
                CASE WHEN flag_name IS NOT NULL THEN format(' OR coalesce((m.flags ->> %L)::boolean, false) IS NOT TRUE', flag_name) ELSE '' END,
                non_empty_pred
            ) INTO found_bad USING records,empty_coa_uuid, reg.coa_type_id;
            IF coalesce(found_bad, false) THEN RAISE EXCEPTION 'Field "%" must be empty!', dim ->> 'cr_col'; END IF;
        ELSIF flag_name IS NOT NULL THEN
            found_bad := false;
            non_empty_pred := a_accounting_non_empty_expr(current_schema(), reg.table_name, dim ->> 'col', 'r');
            EXECUTE format(
                'SELECT true FROM %s r '
                'JOIN a_accounting_account_meta m ON m.coa_type_id = $3 AND m.account_ref = NULLIF(r."account$"::uuid, $2) '
                'WHERE coalesce((m.flags ->> %L)::boolean, false) IS NOT TRUE AND (%s) LIMIT 1',
                rel_txt, flag_name, non_empty_pred
            ) INTO found_bad USING records,empty_coa_uuid, reg.coa_type_id;
            IF coalesce(found_bad, false) THEN RAISE EXCEPTION 'Field "%" must be empty!', dim ->> 'col'; END IF;
        END IF;
    END LOOP;

    FOR res IN SELECT value FROM jsonb_array_elements(reg.resources) LOOP
        flag_name := NULLIF(res ->> 'accounting_flag', '');
        IF trusted_input THEN CONTINUE; END IF;
        IF reg.correspondence AND (res ->> 'balance')::boolean AND flag_name IS NULL THEN CONTINUE; END IF;
        IF reg.correspondence THEN
            IF (res ->> 'balance')::boolean THEN CONTINUE; END IF;
            found_bad := false;
            EXECUTE format(
                'SELECT true FROM %s r '
                'LEFT JOIN a_accounting_account_meta m ON m.coa_type_id = $3 AND m.account_ref = NULLIF(r."account_dr$"::uuid, $2) '
                'WHERE (NULLIF(r."account_dr$"::uuid, $2) IS NULL%s) AND coalesce(r.%I, 0) <> 0 LIMIT 1',
                rel_txt,
                CASE WHEN flag_name IS NOT NULL THEN format(' OR coalesce((m.flags ->> %L)::boolean, false) IS NOT TRUE', flag_name) ELSE '' END,
                res ->> 'dr_col'
            ) INTO found_bad USING records,empty_coa_uuid, reg.coa_type_id;
            IF coalesce(found_bad, false) THEN RAISE EXCEPTION 'Field "%" must be empty!', res ->> 'dr_col'; END IF;

            found_bad := false;
            EXECUTE format(
                'SELECT true FROM %s r '
                'LEFT JOIN a_accounting_account_meta m ON m.coa_type_id = $3 AND m.account_ref = NULLIF(r."account_cr$"::uuid, $2) '
                'WHERE (NULLIF(r."account_cr$"::uuid, $2) IS NULL%s) AND coalesce(r.%I, 0) <> 0 LIMIT 1',
                rel_txt,
                CASE WHEN flag_name IS NOT NULL THEN format(' OR coalesce((m.flags ->> %L)::boolean, false) IS NOT TRUE', flag_name) ELSE '' END,
                res ->> 'cr_col'
            ) INTO found_bad USING records,empty_coa_uuid, reg.coa_type_id;
            IF coalesce(found_bad, false) THEN RAISE EXCEPTION 'Field "%" must be empty!', res ->> 'cr_col'; END IF;
        ELSIF flag_name IS NOT NULL THEN
            found_bad := false;
            EXECUTE format(
                'SELECT true FROM %s r '
                'JOIN a_accounting_account_meta m ON m.coa_type_id = $3 AND m.account_ref = NULLIF(r."account$"::uuid, $2) '
                'WHERE coalesce((m.flags ->> %L)::boolean, false) IS NOT TRUE AND coalesce(r.%I, 0) <> 0 LIMIT 1',
                rel_txt, flag_name, res ->> 'col'
            ) INTO found_bad USING records,empty_coa_uuid, reg.coa_type_id;
            IF coalesce(found_bad, false) THEN RAISE EXCEPTION 'Field "%" must be empty!', res ->> 'col'; END IF;
        END IF;
    END LOOP;

    CALL a_accounting_normalize_flags(reg, records, trusted_input,published);

    -- The simple register balances a recorder at each second and for each
    -- combination of balance dimensions. A fully inactive set is still checked.
    -- Off-balance accounts need no matching posting.
    IF NOT reg.correspondence AND NOT coalesce(in_load_mode,false) THEN
        SELECT coalesce(string_agg(format(', r.%I',d->>'col'),''),'')
          INTO group_columns FROM jsonb_array_elements(reg.dimensions) d WHERE (d->>'balance')::boolean;
        SELECT string_agg(format('sum(CASE WHEN r."record_type$"=0 THEN r.%1$I ELSE -r.%1$I END)<>0',d->>'col'),' OR ')
          INTO imbalanced FROM jsonb_array_elements(reg.resources) d WHERE (d->>'balance')::boolean;
        IF imbalanced IS NOT NULL THEN
            EXECUTE format(
                'SELECT EXISTS (SELECT FROM %s r JOIN a_accounting_account_meta m '
                'ON m.coa_type_id=$2 AND m.account_ref=r."account$" AND NOT m.off_balance '
                'GROUP BY r."recorder$",r."period$"%s HAVING %s)', rel_txt, group_columns, imbalanced)
                INTO found_bad USING records,reg.coa_type_id;
            IF found_bad THEN RAISE EXCEPTION 'Record is invalid! Accounts do not balance'; END IF;
        END IF;
    END IF;

    -- Slot normalization follows validation of all other fields.
    IF reg.max_ext_dimension_count > 0 THEN
        IF trusted_input AND a_accounting_unresolved(reg,records) THEN
            SELECT jsonb_object_agg(k,'NULL'::text) INTO overrides
            FROM jsonb_array_elements(reg.ext_slots_single||reg.ext_slots_dr||reg.ext_slots_cr) s
            CROSS JOIN LATERAL (VALUES(s->>'kind_col'),(s->>'val_col')) slot(k);
            EXECUTE format('SELECT ARRAY(SELECT %s FROM unnest($1) r ORDER BY r."rn$")',
                a_accounting_projection(reg,overrides)) INTO records USING records;
        ELSE
            CALL a_accounting_normalize_ext_slots(reg,records,NULL,published);
        END IF;
        CALL a_accounting_check_row_size(reg,records,published);
    END IF;
END;
$$;
REVOKE ALL ON PROCEDURE a_accounting_validate_and_normalize_rows(text, anyarray, boolean, boolean) FROM PUBLIC, r1_runtime;

-- The recorder is already locked. Reserve a partition before waiting on
-- dimensions. All AT levels and CT for a set use that one partition, even
-- for a new key. Recalculation folds all partitions back into zero.
CREATE OR REPLACE FUNCTION a_accounting_lock_dimensions(
    in_type_id text, in_keys jsonb, in_for_update boolean
) RETURNS integer LANGUAGE plpgsql AS $lock$
DECLARE
    binding record;
    dims text[];
    side_keys jsonb;
    side_ids bigint[];
    partition_id integer := 0;
    pair record;
    space integer := hashtext(current_schema() || ':accounting-partition:' || in_type_id);
BEGIN
    IF in_keys IS NULL OR in_keys='[]'::jsonb THEN RETURN 0; END IF;
    SELECT b.correspondence,b.dimensions,b.enable_totals_splitting AND o.use_splitter AS split_mode
      INTO STRICT binding FROM a_accounting_register_binding b
      JOIN a_accounting_register_options o USING (type_id) WHERE b.type_id=in_type_id;
    SELECT ARRAY['account$'] || coalesce(array_agg(d->>'col'), '{}') INTO dims
      FROM jsonb_array_elements(binding.dimensions) d WHERE (d->>'balance')::boolean;
    IF binding.split_mode AND NOT pg_try_advisory_xact_lock(space,0) THEN
        -- The first concurrent writer uses partition 2. Never wait
        -- for a partition while holding recorder or transaction locks.
        partition_id := 2;
        WHILE NOT pg_try_advisory_xact_lock(space,partition_id) LOOP
            partition_id := partition_id+1;
        END LOOP;
    END IF;
    -- Explicit data locks on Account apply to either side. LockForUpdate
    -- conflicts within the same side, also for the old image of a set.
    WITH sides AS (
        SELECT s.side, (k - ARRAY['account_dr$', 'account_cr$']) ||
            jsonb_build_object('account$',k->s.side) AS obj
          FROM jsonb_array_elements(in_keys) k
          CROSS JOIN unnest(CASE WHEN binding.correspondence THEN ARRAY['account_dr$','account_cr$']
                                 ELSE ARRAY['account$'] END) s(side)
         WHERE NOT binding.correspondence
            OR (k->>s.side)::uuid > '00000000-0000-0000-0000-00000000ffff'::uuid
    )
    SELECT jsonb_agg(obj), array_agg(a_tx_key(40,'accounting-side:'||in_type_id||':'||side,
            (SELECT jsonb_agg(obj->field ORDER BY field) FROM unnest(dims) field))) FILTER (WHERE binding.split_mode)
      INTO side_keys,side_ids FROM sides;
    IF side_keys IS NULL THEN RETURN partition_id; END IF;
    FOR pair IN SELECT ns,k,bool_or(ex) AS exclusive_mode,bool_or(partial_reader) AS pr,bool_or(full_writer) AS fw
      FROM a_data_lock_pairs(in_type_id,side_keys,dims,true,false,NOT binding.split_mode,false,binding.split_mode)
      GROUP BY ns,k ORDER BY ns,k LOOP
        CALL a_take_data_lock_pair(pair.ns,pair.k,pair.exclusive_mode,pair.pr,pair.fw);
    END LOOP;
    IF binding.split_mode THEN
        IF in_for_update THEN PERFORM a_tx_locks(side_ids);
        ELSE PERFORM a_tx_locks('{}',side_ids); END IF;
    END IF;
    RETURN partition_id;
END $lock$;
REVOKE ALL ON FUNCTION a_accounting_lock_dimensions(text,jsonb,boolean) FROM PUBLIC,r1_runtime;

-- The conflict target on small totals keys is a unique index. For keys
-- wider than one index, compare every typed component (including NULL)
-- while holding the register's write guard. Never treat a hash as identity.
DROP FUNCTION IF EXISTS a_accounting_accumulate_sql(name,text[],text[],boolean);
CREATE OR REPLACE FUNCTION a_accounting_accumulate_sql(
    in_relation name, in_keys text[], in_values text[], in_split_column boolean, in_partition integer DEFAULT 0
) RETURNS text LANGUAGE plpgsql STABLE AS $$
DECLARE
    keys_sql text := array_to_string(in_keys, ', ');
    conflict_sql text := keys_sql || CASE WHEN in_split_column THEN ', "splitter$"' ELSE '' END;
    values_sql text := array_to_string(in_values, ', ');
    columns_sql text := conflict_sql || ', ' || values_sql;
    select_sql text := keys_sql || CASE WHEN in_split_column THEN format(', %s AS "splitter$"',in_partition) ELSE '' END || ', ' || values_sql;
    assignments text;
    predicate text;
    insert_sql text;
BEGIN
    IF cardinality(in_keys) + in_split_column::integer <= 32 THEN
        SELECT string_agg(format('%1$s = tgt.%1$s + EXCLUDED.%1$s', rc), ', ')
          INTO assignments FROM unnest(in_values) rc;
        RETURN format('INSERT INTO %I.%I AS tgt (%s) SELECT %s FROM agg ORDER BY %s '
                      'ON CONFLICT (%s) DO UPDATE SET %s',
            current_schema(), in_relation, columns_sql, select_sql, keys_sql, conflict_sql, assignments);
    END IF;
    SELECT string_agg(format('%1$s = tgt.%1$s + src.%1$s', rc), ', ')
      INTO assignments FROM unnest(in_values) rc;
    SELECT string_agg(format('tgt.%1$s IS NOT DISTINCT FROM src.%1$s', kc), ' AND ')
      INTO predicate FROM unnest(in_keys) kc;
    IF in_split_column THEN predicate := predicate || ' AND tgt."splitter$"=src."splitter$"'; END IF;
    SELECT string_agg('src.' || col, ', ' ORDER BY i) INTO insert_sql
      FROM unnest(in_keys || CASE WHEN in_split_column THEN ARRAY['"splitter$"'] ELSE '{}'::text[] END ||
                    in_values) WITH ORDINALITY t(col, i);
    RETURN format('MERGE INTO %I.%I tgt USING (SELECT %s FROM agg ORDER BY %s) src ON %s '
                  'WHEN MATCHED THEN UPDATE SET %s WHEN NOT MATCHED THEN INSERT (%s) VALUES (%s)',
        current_schema(), in_relation, select_sql, keys_sql, predicate, assignments, columns_sql, insert_sql);
END $$;
REVOKE ALL ON FUNCTION a_accounting_accumulate_sql(name,text[],text[],boolean,integer) FROM PUBLIC, r1_runtime;

-- Partitioned writes no longer issue per-key SELECT FOR UPDATE probes.
DROP FUNCTION IF EXISTS a_accounting_split_lookup_sql(name,text[],jsonb);

-- Builds & applies deltas to $at0..$atM and $ct from signed movement relations.
-- Used by both incremental writes (in_mode = 'incremental', optional concurrent splitter$) and rebuilds (in_mode = 'rebuild').
DROP PROCEDURE IF EXISTS a_accounting_apply_delta_sources(a_accounting_register_binding, text, text,
    timestamp without time zone, timestamp without time zone, boolean, boolean, boolean);
CREATE OR REPLACE PROCEDURE a_accounting_apply_delta_sources(
    in_reg a_accounting_register_binding,
    in_source_sql text,
    in_mode text,              -- 'incremental' or 'rebuild'
    in_min_calc timestamp without time zone,
    in_last_calc timestamp without time zone,
    in_do_present boolean,
    in_do_months boolean,
    in_partition integer,
    previous_rows anyarray, proposed_rows anyarray
) LANGUAGE plpgsql AS $$
DECLARE
    k integer;
    i integer;
    at_rel name;
    ct_rel name;
    dim jsonb;
    res jsonb;
    slot_arr jsonb;
    sides_sql text;
    dr_sql text;
    cr_sql text;
    single_sql text;
    dim_select_dr text[];
    dim_select_cr text[];
    dim_select_single text[];
    res_select_dr text[];
    res_select_cr text[];
    res_select_single text[];
    val_select_dr text[];
    val_select_cr text[];
    val_select_single text[];
    key_cols text[];
    res_cols text[];
    res_sum_cols text[];
    per_res_unions text[];
    res_idx integer;
    r_cnt integer;
    bucket_sql text;
    present_ts constant timestamp without time zone := '3999-11-01 00:00:00'::timestamp;
    tbl_has_split boolean := in_reg.enable_totals_splitting;
    key_count integer;
    slot_join text := '';
BEGIN
    IF in_mode='incremental' THEN
        SELECT greatest(
            2 + in_reg.max_ext_dimension_count + jsonb_array_length(in_reg.dimensions),
            CASE WHEN in_reg.correspondence THEN
                3 + coalesce(sum(CASE WHEN (d->>'balance')::boolean THEN 1 ELSE 2 END), 0)
            ELSE 0 END) + tbl_has_split::integer
        INTO key_count FROM jsonb_array_elements(in_reg.dimensions) d;
        IF key_count > 32 THEN
            -- There is no unique index covering a key this wide. Protect
            -- first inserts in this partition only. A stale fixed snapshot
            -- must fail on the witness before it reaches MERGE.
            PERFORM a_tx_mark(ARRAY[a_tx_key(41,'accounting-partition:'||in_reg.type_id,to_jsonb(in_partition))]);
        END IF;
    END IF;
    -- Read the flags once per account instead of one join for each allowed position.
    IF in_reg.max_ext_dimension_count > 0 THEN
        slot_join := 'LEFT JOIN LATERAL (SELECT array_agg(e.turnovers_only ORDER BY e.line_no) AS turnovers, '
            'array_agg(e.flags ORDER BY e.line_no) AS flags FROM a_accounting_account_ext_dim e '
            'WHERE e.coa_type_id = am.coa_type_id AND e.account_ref = am.account_ref) ed ON true';
    END IF;
    -- Build normalized per-side active movement extraction CTE SQL
    -- Columns emitted: sign (smallint), m_period (timestamp), account$ (uuid), acc_ext_count (smallint), acc_flags (jsonb),
    --   <all dims>, <res1..resR (signed balance delta)>, <res1_dt..>, <res1_ct..>, val1..M (md_scalar_ref_union), to1..M (bool), sflags1..M (jsonb)
    IF in_reg.correspondence THEN
        dim_select_dr := '{}'; dim_select_cr := '{}';
        FOR dim IN SELECT value FROM jsonb_array_elements(in_reg.dimensions) LOOP
            IF (dim->>'balance')::boolean THEN
                dim_select_dr := dim_select_dr || format('src.%I', dim->>'col');
                dim_select_cr := dim_select_cr || format('src.%I', dim->>'col');

            ELSE
                dim_select_dr := dim_select_dr || format('src.%I AS %I', dim->>'dr_col', dim->>'col');
                dim_select_cr := dim_select_cr || format('src.%I AS %I', dim->>'cr_col', dim->>'col');
            END IF;
        END LOOP;

        res_select_dr := '{}'; res_select_cr := '{}';
        FOR res IN SELECT value FROM jsonb_array_elements(in_reg.resources) LOOP
            IF (res->>'balance')::boolean THEN
                res_select_dr := res_select_dr
                    || format('(src._sign * src.%I)::numeric(21,%s) AS %I', res->>'col', (res->>'precision')::int, res->>'col')
                    || format('(src._sign * src.%I)::numeric(21,%s) AS %I', res->>'col', (res->>'precision')::int, regexp_replace(res->>'col', '[$]$', '') || '_dt$')
                    || format('0::numeric(21,%s) AS %I', (res->>'precision')::int, regexp_replace(res->>'col', '[$]$', '') || '_ct$');
                res_select_cr := res_select_cr
                    || format('(-src._sign * src.%I)::numeric(21,%s) AS %I', res->>'col', (res->>'precision')::int, res->>'col')
                    || format('0::numeric(21,%s) AS %I', (res->>'precision')::int, regexp_replace(res->>'col', '[$]$', '') || '_dt$')
                    || format('(src._sign * src.%I)::numeric(21,%s) AS %I', res->>'col', (res->>'precision')::int, regexp_replace(res->>'col', '[$]$', '') || '_ct$');
            ELSE
                res_select_dr := res_select_dr
                    || format('(src._sign * coalesce(src.%I, CASE WHEN src._sign < 0 THEN 0 END))::numeric(21,%s) AS %I', res->>'dr_col', (res->>'precision')::int, res->>'col')
                    || format('(src._sign * coalesce(src.%I, 0))::numeric(21,%s) AS %I', res->>'dr_col', (res->>'precision')::int, regexp_replace(res->>'col', '[$]$', '') || '_dt$')
                    || format('0::numeric(21,%s) AS %I', (res->>'precision')::int, regexp_replace(res->>'col', '[$]$', '') || '_ct$');
                res_select_cr := res_select_cr
                    || format('(-src._sign * coalesce(src.%I, CASE WHEN src._sign < 0 THEN 0 END))::numeric(21,%s) AS %I', res->>'cr_col', (res->>'precision')::int, res->>'col')
                    || format('0::numeric(21,%s) AS %I', (res->>'precision')::int, regexp_replace(res->>'col', '[$]$', '') || '_dt$')
                    || format('(src._sign * coalesce(src.%I, 0))::numeric(21,%s) AS %I', res->>'cr_col', (res->>'precision')::int, regexp_replace(res->>'col', '[$]$', '') || '_ct$');
            END IF;
        END LOOP;

        val_select_dr := '{}'; val_select_cr := '{}';
        FOR i IN 1..in_reg.max_ext_dimension_count LOOP
            SELECT value INTO STRICT slot_arr FROM jsonb_array_elements(in_reg.ext_slots_dr) WHERE (value->>'slot')::int = i;
            val_select_dr := val_select_dr
                || format('src.%I AS %I', slot_arr->>'val_col', 'val' || i || '$')
                || format('coalesce(ed.turnovers[%1$s], false) AS %I', i, 'to' || i || '$')
                || format('coalesce(ed.flags[%1$s], ''{}''::jsonb) AS %I', i, 'sflags' || i || '$');
            SELECT value INTO STRICT slot_arr FROM jsonb_array_elements(in_reg.ext_slots_cr) WHERE (value->>'slot')::int = i;
            val_select_cr := val_select_cr
                || format('src.%I AS %I', slot_arr->>'val_col', 'val' || i || '$')
                || format('coalesce(ed.turnovers[%1$s], false) AS %I', i, 'to' || i || '$')
                || format('coalesce(ed.flags[%1$s], ''{}''::jsonb) AS %I', i, 'sflags' || i || '$');
        END LOOP;

        dr_sql := format(
            'SELECT date_trunc(''month'', src."period$") AS m_period, src._sign, src."account_dr$"::%I.%I AS "account$", coalesce(am.ext_dim_count,0) AS ext_dim_count, %s '
            'FROM (%s) src '
            'LEFT JOIN a_accounting_account_meta am ON am.coa_type_id = %L AND am.account_ref = src."account_dr$"::uuid '
            '%s '
            'WHERE src."active$" AND NOT a_accounting_is_empty_ref(src."account_dr$"::uuid)',
            current_schema(), in_reg.coa_ref_domain,
            array_to_string(dim_select_dr || res_select_dr || val_select_dr, ', '),
            in_source_sql, in_reg.coa_type_id,
            slot_join
        );
        cr_sql := format(
            'SELECT date_trunc(''month'', src."period$") AS m_period, src._sign, src."account_cr$"::%I.%I AS "account$", coalesce(am.ext_dim_count,0) AS ext_dim_count, %s '
            'FROM (%s) src '
            'LEFT JOIN a_accounting_account_meta am ON am.coa_type_id = %L AND am.account_ref = src."account_cr$"::uuid '
            '%s '
            'WHERE src."active$" AND NOT a_accounting_is_empty_ref(src."account_cr$"::uuid)',
            current_schema(), in_reg.coa_ref_domain,
            array_to_string(dim_select_cr || res_select_cr || val_select_cr, ', '),
            in_source_sql, in_reg.coa_type_id,
            slot_join
        );
        sides_sql := dr_sql || ' UNION ALL ' || cr_sql;
    ELSE
        dim_select_single := '{}';
        FOR dim IN SELECT value FROM jsonb_array_elements(in_reg.dimensions) LOOP
            dim_select_single := dim_select_single || format('src.%I', dim->>'col');
        END LOOP;
        res_select_single := '{}';
        FOR res IN SELECT value FROM jsonb_array_elements(in_reg.resources) LOOP
            res_select_single := res_select_single
                || format('((CASE WHEN src."record_type$"::smallint = 0 THEN 1 ELSE -1 END) * src._sign * coalesce(src.%I, CASE WHEN src._sign < 0 THEN 0 END))::numeric(21,%s) AS %I',
                    res->>'col', (res->>'precision')::int, res->>'col')
                || format('((CASE WHEN src."record_type$"::smallint = 0 THEN src._sign ELSE 0 END) * coalesce(src.%I, 0))::numeric(21,%s) AS %I',
                    res->>'col', (res->>'precision')::int, regexp_replace(res->>'col', '[$]$', '') || '_dt$')
                || format('((CASE WHEN src."record_type$"::smallint = 1 THEN src._sign ELSE 0 END) * coalesce(src.%I, 0))::numeric(21,%s) AS %I',
                    res->>'col', (res->>'precision')::int, regexp_replace(res->>'col', '[$]$', '') || '_ct$');
        END LOOP;
        val_select_single := '{}';
        FOR i IN 1..in_reg.max_ext_dimension_count LOOP
            SELECT value INTO STRICT slot_arr FROM jsonb_array_elements(in_reg.ext_slots_single) WHERE (value->>'slot')::int = i;
            val_select_single := val_select_single
                || format('src.%I AS %I', slot_arr->>'val_col', 'val' || i || '$')
                || format('coalesce(ed.turnovers[%1$s], false) AS %I', i, 'to' || i || '$')
                || format('coalesce(ed.flags[%1$s], ''{}''::jsonb) AS %I', i, 'sflags' || i || '$');
        END LOOP;
        sides_sql := format(
            'SELECT date_trunc(''month'', src."period$") AS m_period, src._sign, src."account$"::%I.%I AS "account$", coalesce(am.ext_dim_count,0) AS ext_dim_count, %s '
            'FROM (%s) src '
            'LEFT JOIN a_accounting_account_meta am ON am.coa_type_id = %L AND am.account_ref = src."account$"::uuid '
            '%s '
            'WHERE src."active$" AND NOT a_accounting_is_empty_ref(src."account$"::uuid)',
            current_schema(), in_reg.coa_ref_domain,
            array_to_string(dim_select_single || res_select_single || val_select_single, ', '),
            in_source_sql, in_reg.coa_type_id,
            slot_join
        );
    END IF;

    r_cnt := jsonb_array_length(in_reg.resources);

    -- Apply per ATk (k = 0..M)
    -- An unused level has no input and has already been cleared for a rebuild.
    FOR k IN
        SELECT 0 UNION SELECT DISTINCT ext_dim_count FROM a_accounting_account_meta
        WHERE coa_type_id=in_reg.coa_type_id AND ext_dim_count BETWEEN 1 AND in_reg.max_ext_dimension_count
        ORDER BY 1
    LOOP
        at_rel := (in_reg.table_name || '$at' || k)::name;
        key_cols := ARRAY['"period$"', '"account$"'];
        FOR dim IN SELECT value FROM jsonb_array_elements(in_reg.dimensions) LOOP
            key_cols := key_cols || format('%I', dim->>'col');
        END LOOP;
        IF k > 0 THEN
            FOR i IN 1..k LOOP
                key_cols := key_cols || format('%I', 'val' || i || '$');
            END LOOP;
        END IF;

        res_cols := '{}'; res_sum_cols := '{}';
        FOR res IN SELECT value FROM jsonb_array_elements(in_reg.resources) LOOP
            res_cols := res_cols
                || format('%I', res->>'col')
                || format('%I', regexp_replace(res->>'col', '[$]$', '') || '_turnover_dt$')
                || format('%I', regexp_replace(res->>'col', '[$]$', '') || '_turnover_ct$')
                || format('%I', regexp_replace(res->>'col', '[$]$', '') || '_turnover$');
            res_sum_cols := res_sum_cols
                || format('sum(%I)::numeric(21,%s) AS %I', res->>'col', (res->>'precision')::int, res->>'col')
                || format('sum(%I)::numeric(21,%s) AS %I', regexp_replace(res->>'col', '[$]$', '') || '_turnover_dt$', (res->>'precision')::int, regexp_replace(res->>'col', '[$]$', '') || '_turnover_dt$')
                || format('sum(%I)::numeric(21,%s) AS %I', regexp_replace(res->>'col', '[$]$', '') || '_turnover_ct$', (res->>'precision')::int, regexp_replace(res->>'col', '[$]$', '') || '_turnover_ct$')
                || format('sum(%I)::numeric(21,%s) AS %I', regexp_replace(res->>'col', '[$]$', '') || '_turnover$', (res->>'precision')::int, regexp_replace(res->>'col', '[$]$', '') || '_turnover$');
        END LOOP;

        -- Build per-resource UNION ALL for ExtDimensionAccountingFlag + TurnoversOnly slot masking!
        -- Notice bucket types:
        --   1) Present totals ('3999-11-01'): r$ = bal_delta, turnovers = 0; TurnoversOnly masked to NULL
        --   2) Monthly gross turnovers at m_period (when in [in_min_calc .. in_last_calc]): turnover_dt$, turnover_ct$; TurnoversOnly preserved!
        --   3) Monthly net balance-affecting turnover r_turnover$ at m_period (when in [in_min_calc .. in_last_calc]): TurnoversOnly masked to NULL!
        --   4) Monthly opening balances at each month p IN [in_min_calc .. in_last_calc] with p > m_period: r$; TurnoversOnly masked to NULL!
        per_res_unions := '{}';
        res_idx := 0;
        FOR res IN SELECT value FROM jsonb_array_elements(in_reg.resources) LOOP
            res_idx := res_idx + 1;
            DECLARE
                bal_val_exprs text[] := '{}';
                trn_val_exprs text[] := '{}';
                flag_name text := res->>'ext_dim_flag';
                -- A new side produces a key even for an enabled resource of zero.
                -- Old sides also visit disabled masks, with zero contribution.
                -- Rebuilds discard empty AT groups after aggregation.
                include_resource text := format('s.%I %s', res->>'col',
                    CASE WHEN in_mode='incremental' THEN 'IS NOT NULL' ELSE '<> 0' END);
                old_turnover_periods text[] := '{}';
                trn_dt_cols text[] := '{}';
                trn_net_cols text[] := '{}';
                bal_cols text[] := '{}';
                r2 jsonb;
                r2_idx integer := 0;
            BEGIN
                IF k > 0 THEN
                    FOR i IN 1..k LOOP
                        bal_val_exprs := bal_val_exprs || format(
                            'CASE WHEN s.%I THEN NULL WHEN %s THEN s.%I ELSE NULL END AS %I',
                            'to' || i || '$',
                            CASE WHEN flag_name IS NULL THEN 'true' ELSE format('coalesce((s.%I ->> %L)::boolean, false)', 'sflags' || i || '$', flag_name) END,
                            'val' || i || '$', 'val' || i || '$'
                        );
                        trn_val_exprs := trn_val_exprs || format(
                            'CASE WHEN %s THEN s.%I ELSE NULL END AS %I',
                            CASE WHEN flag_name IS NULL THEN 'true' ELSE format('coalesce((s.%I ->> %L)::boolean, false)', 'sflags' || i || '$', flag_name) END,
                            'val' || i || '$', 'val' || i || '$'
                        );
                    END LOOP;
                END IF;
                FOR r2 IN SELECT value FROM jsonb_array_elements(in_reg.resources) LOOP
                    r2_idx := r2_idx + 1;
                    IF r2_idx = res_idx THEN
                        bal_cols := bal_cols
                            || format('s.%I AS %I', res->>'col', res->>'col')
                            || format('0::numeric(21,%s) AS %I', (r2->>'precision')::int, regexp_replace(r2->>'col', '[$]$', '') || '_turnover_dt$')
                            || format('0::numeric(21,%s) AS %I', (r2->>'precision')::int, regexp_replace(r2->>'col', '[$]$', '') || '_turnover_ct$')
                            || format('0::numeric(21,%s) AS %I', (r2->>'precision')::int, regexp_replace(r2->>'col', '[$]$', '') || '_turnover$');
                        trn_dt_cols := trn_dt_cols
                            || format('0::numeric(21,%s) AS %I', (r2->>'precision')::int, r2->>'col')
                            || format('s.%I AS %I', regexp_replace(res->>'col', '[$]$', '') || '_dt$', regexp_replace(r2->>'col', '[$]$', '') || '_turnover_dt$')
                            || format('s.%I AS %I', regexp_replace(res->>'col', '[$]$', '') || '_ct$', regexp_replace(r2->>'col', '[$]$', '') || '_turnover_ct$')
                            || format('0::numeric(21,%s) AS %I', (r2->>'precision')::int, regexp_replace(r2->>'col', '[$]$', '') || '_turnover$');
                        trn_net_cols := trn_net_cols
                            || format('0::numeric(21,%s) AS %I', (r2->>'precision')::int, r2->>'col')
                            || format('0::numeric(21,%s) AS %I', (r2->>'precision')::int, regexp_replace(r2->>'col', '[$]$', '') || '_turnover_dt$')
                            || format('0::numeric(21,%s) AS %I', (r2->>'precision')::int, regexp_replace(r2->>'col', '[$]$', '') || '_turnover_ct$')
                            || format('s.%I AS %I', res->>'col', regexp_replace(r2->>'col', '[$]$', '') || '_turnover$');
                    ELSE
                        bal_cols := bal_cols
                            || format('0::numeric(21,%s) AS %I', (r2->>'precision')::int, r2->>'col')
                            || format('0::numeric(21,%s) AS %I', (r2->>'precision')::int, regexp_replace(r2->>'col', '[$]$', '') || '_turnover_dt$')
                            || format('0::numeric(21,%s) AS %I', (r2->>'precision')::int, regexp_replace(r2->>'col', '[$]$', '') || '_turnover_ct$')
                            || format('0::numeric(21,%s) AS %I', (r2->>'precision')::int, regexp_replace(r2->>'col', '[$]$', '') || '_turnover$');
                        trn_dt_cols := trn_dt_cols
                            || format('0::numeric(21,%s) AS %I', (r2->>'precision')::int, r2->>'col')
                            || format('0::numeric(21,%s) AS %I', (r2->>'precision')::int, regexp_replace(r2->>'col', '[$]$', '') || '_turnover_dt$')
                            || format('0::numeric(21,%s) AS %I', (r2->>'precision')::int, regexp_replace(r2->>'col', '[$]$', '') || '_turnover_ct$')
                            || format('0::numeric(21,%s) AS %I', (r2->>'precision')::int, regexp_replace(r2->>'col', '[$]$', '') || '_turnover$');
                        trn_net_cols := trn_net_cols
                            || format('0::numeric(21,%s) AS %I', (r2->>'precision')::int, r2->>'col')
                            || format('0::numeric(21,%s) AS %I', (r2->>'precision')::int, regexp_replace(r2->>'col', '[$]$', '') || '_turnover_dt$')
                            || format('0::numeric(21,%s) AS %I', (r2->>'precision')::int, regexp_replace(r2->>'col', '[$]$', '') || '_turnover_ct$')
                            || format('0::numeric(21,%s) AS %I', (r2->>'precision')::int, regexp_replace(r2->>'col', '[$]$', '') || '_turnover$');
                    END IF;
                END LOOP;

                DECLARE
                    base_dim_cols text[] := '{}';
                BEGIN
                    FOR dim IN SELECT value FROM jsonb_array_elements(in_reg.dimensions) LOOP
                        base_dim_cols := base_dim_cols || format('s.%I', dim->>'col');
                    END LOOP;

                    IF in_do_present THEN
                        per_res_unions := per_res_unions || format(
                            'SELECT %L::timestamp AS "period$", s."account$", %s FROM base_sides s WHERE %s',
                            present_ts, array_to_string(base_dim_cols || bal_val_exprs || bal_cols, ', '),
                            include_resource
                        );
                        old_turnover_periods := array_append(old_turnover_periods,
                            format('SELECT %L::timestamp AS p', present_ts));
                    END IF;
                    IF in_do_months AND in_last_calc > '0001-01-01 00:00:00'::timestamp AND in_min_calc <= in_last_calc THEN
                        -- Monthly gross turnover keeps TurnoversOnly positions.
                        per_res_unions := per_res_unions || format(
                            'SELECT s.m_period AS "period$", s."account$", %s FROM base_sides s '
                            'WHERE s.m_period BETWEEN %L::timestamp AND %L::timestamp AND %s',
                            array_to_string(base_dim_cols || trn_val_exprs || trn_dt_cols, ', '),
                            in_min_calc, in_last_calc, include_resource
                        );
                        -- Net turnover and following opening balances use the balance mask.
                        per_res_unions := per_res_unions || format(
                            'SELECT s.m_period AS "period$", s."account$", %s FROM base_sides s '
                            'WHERE s.m_period BETWEEN %L::timestamp AND %L::timestamp AND %s',
                            array_to_string(base_dim_cols || bal_val_exprs || trn_net_cols, ', '),
                            in_min_calc, in_last_calc, include_resource
                        );
                        per_res_unions := per_res_unions || format(
                            'SELECT m.p AS "period$", s."account$", %s FROM base_sides s '
                            'CROSS JOIN generate_series(greatest(%L::timestamp, (s.m_period + interval ''1 month'')::timestamp), %L::timestamp, interval ''1 month'') AS m(p) '
                            'WHERE %s',
                            array_to_string(base_dim_cols || bal_val_exprs || bal_cols, ', '),
                            in_min_calc, in_last_calc, include_resource
                        );
                        old_turnover_periods := array_append(old_turnover_periods,
                            format('SELECT generate_series(greatest(%L::timestamp, s.m_period + interval ''1 month''), %L::timestamp, interval ''1 month'') AS p',
                                in_min_calc, in_last_calc));
                    END IF;
                    -- Removing old sides visits both masks in every affected period.
                    -- The gross key has no amount outside the movement month. Emit it
                    -- only where TurnoversOnly can distinguish it from the balance key.
                    IF in_mode='incremental' AND k>0 AND cardinality(old_turnover_periods)>0 THEN
                        per_res_unions := per_res_unions || format(
                            'SELECT m.p, s."account$", %s FROM base_sides s CROSS JOIN LATERAL (%s) m '
                            'WHERE s._sign < 0 AND (%s)',
                            array_to_string(base_dim_cols || trn_val_exprs ||
                                array_fill('0::numeric'::text, ARRAY[cardinality(res_cols)]), ', '),
                            array_to_string(old_turnover_periods, ' UNION ALL '),
                            (SELECT string_agg(format('s.%I', 'to'||slot||'$'), ' OR ')
                                FROM generate_series(1,k) slot)
                        );
                    END IF;
                END;
            END;
        END LOOP;

        IF cardinality(per_res_unions) = 0 THEN CONTINUE; END IF;

        -- AT0 gets ALL rows (account ext_dim_count >= 0); AT{k} for k>=1 gets ONLY accounts with ext_dim_count = k!
        bucket_sql := format(
            'WITH base_sides AS MATERIALIZED (SELECT * FROM (%s) all_sides WHERE %s), '
            'exploded AS (%s), '
            'agg AS (SELECT %s, %s FROM exploded GROUP BY %s %s) ',
            sides_sql,
            CASE WHEN k = 0 THEN 'true' ELSE format('ext_dim_count = %s', k) END,
            array_to_string(per_res_unions, ' UNION ALL '),
            array_to_string(key_cols, ', '),
            array_to_string(res_sum_cols, ', '),
            array_to_string(key_cols, ', '),
            CASE WHEN in_mode = 'rebuild' THEN 'HAVING ' || array_to_string(
                ARRAY(SELECT format('sum(%s) <> 0', rc) FROM unnest(res_cols) rc), ' OR ')
            ELSE '' END
        );

        IF in_mode = 'rebuild' THEN
            EXECUTE bucket_sql || format(
                'INSERT INTO %I.%I (%s%s, %s) SELECT %s%s, %s FROM agg ORDER BY %s',
                current_schema(), at_rel,
                array_to_string(key_cols, ', '),
                CASE WHEN tbl_has_split THEN ', "splitter$"' ELSE '' END,
                array_to_string(res_cols, ', '),
                array_to_string(key_cols, ', '),
                CASE WHEN tbl_has_split THEN ', 0' ELSE '' END,
                array_to_string(res_cols, ', '),
                array_to_string(key_cols, ', ')
            );
        ELSE
            EXECUTE bucket_sql || a_accounting_accumulate_sql(at_rel,key_cols,res_cols,tbl_has_split,in_partition)
                USING previous_rows,proposed_rows;
        END IF;
    END LOOP;

    -- 3. Apply correspondence totals R$ct (when correspondence = true AND monthly window active)
    IF in_reg.correspondence AND in_do_months AND in_last_calc > '0001-01-01 00:00:00'::timestamp AND in_min_calc <= in_last_calc THEN
        ct_rel := (in_reg.table_name || '$ct')::name;
        DECLARE
            ct_key_cols text[] := ARRAY['"period$"', '"account_dr$"', '"account_cr$"'];
            ct_key_exprs text[] := ARRAY['date_trunc(''month'', src."period$") AS "period$"', format('src."account_dr$"::%I.%I', current_schema(), in_reg.coa_ref_domain), format('src."account_cr$"::%I.%I', current_schema(), in_reg.coa_ref_domain)];
            ct_res_cols text[] := '{}';
            ct_res_sums text[] := '{}';

        BEGIN
            FOR dim IN SELECT value FROM jsonb_array_elements(in_reg.dimensions) LOOP
                IF (dim->>'balance')::boolean THEN
                    ct_key_cols := ct_key_cols || format('%I', dim->>'col');
                    ct_key_exprs := ct_key_exprs || format('src.%I', dim->>'col');
                ELSE
                    ct_key_cols := ct_key_cols || format('%I', dim->>'dr_col') || format('%I', dim->>'cr_col');
                    ct_key_exprs := ct_key_exprs || format('src.%I', dim->>'dr_col') || format('src.%I', dim->>'cr_col');
                END IF;
            END LOOP;
            FOR res IN SELECT value FROM jsonb_array_elements(in_reg.resources) LOOP
                IF (res->>'balance')::boolean THEN
                    ct_res_cols := ct_res_cols || format('%I', res->>'col');
                    ct_res_sums := ct_res_sums || format('sum(src._sign * src.%I)::numeric(21,%s) AS %I', res->>'col', (res->>'precision')::int, res->>'col');

                ELSE
                    ct_res_cols := ct_res_cols || format('%I', res->>'dr_col') || format('%I', res->>'cr_col');
                    ct_res_sums := ct_res_sums
                        || format('sum(src._sign * coalesce(src.%I, 0))::numeric(21,%s) AS %I', res->>'dr_col', (res->>'precision')::int, res->>'dr_col')
                        || format('sum(src._sign * coalesce(src.%I, 0))::numeric(21,%s) AS %I', res->>'cr_col', (res->>'precision')::int, res->>'cr_col');

                END IF;
            END LOOP;


            -- CT retains one row per active correspondence key even if all sums are zero.
            bucket_sql := format(
                'WITH agg AS (SELECT %s, %s FROM (%s) src '
                'WHERE src."active$" AND date_trunc(''month'', src."period$") BETWEEN %L::timestamp AND %L::timestamp '
                'GROUP BY %s) ',
                array_to_string(ct_key_exprs, ', '),
                array_to_string(ct_res_sums, ', '),
                in_source_sql,
                in_min_calc, in_last_calc,
                (SELECT string_agg(g::text, ', ') FROM generate_series(1, cardinality(ct_key_exprs)) g)
            );
            IF in_mode = 'rebuild' THEN
                EXECUTE bucket_sql || format(
                    'INSERT INTO %I.%I (%s%s, %s) SELECT %s%s, %s FROM agg ORDER BY %s',
                    current_schema(), ct_rel,
                    array_to_string(ct_key_cols, ', '),
                    CASE WHEN tbl_has_split THEN ', "splitter$"' ELSE '' END,
                    array_to_string(ct_res_cols, ', '),
                    array_to_string(ct_key_cols, ', '),
                    CASE WHEN tbl_has_split THEN ', 0' ELSE '' END,
                    array_to_string(ct_res_cols, ', '),
                    array_to_string(ct_key_cols, ', ')
                );
            ELSE
                EXECUTE bucket_sql || a_accounting_accumulate_sql(ct_rel,ct_key_cols,ct_res_cols,tbl_has_split,in_partition)
                USING previous_rows,proposed_rows;
            END IF;
        END;
    END IF;
END;
$$;
REVOKE ALL ON PROCEDURE a_accounting_apply_delta_sources(a_accounting_register_binding, text, text, timestamp without time zone, timestamp without time zone, boolean, boolean, integer, anyarray, anyarray) FROM PUBLIC, r1_runtime;

CREATE OR REPLACE PROCEDURE a_accounting_apply_delta_sources(
    in_reg a_accounting_register_binding,
    in_source_sql text,
    in_mode text,              -- 'incremental' or 'rebuild'
    in_min_calc timestamp without time zone,
    in_last_calc timestamp without time zone,
    in_do_present boolean,
    in_do_months boolean,
    in_partition integer DEFAULT 0
) LANGUAGE plpgsql AS $rebuild$
BEGIN
    -- Rebuilds read the durable table. Specialize the same projection for its row type.
    EXECUTE format('CALL %1$I.a_accounting_apply_delta_sources($1,$2,$3,$4,$5,$6,$7,$8,
        NULL::%1$I.%2$I[],NULL::%1$I.%2$I[])',current_schema(),in_reg.table_name)
        USING in_reg,in_source_sql,in_mode,in_min_calc,in_last_calc,in_do_present,in_do_months,in_partition;
END $rebuild$;
REVOKE ALL ON PROCEDURE a_accounting_apply_delta_sources(a_accounting_register_binding, text, text, timestamp without time zone, timestamp without time zone, boolean, boolean, integer) FROM PUBLIC, r1_runtime;

-- A key is present even if no scalar/ref branch is selected (Undefined).
-- Use exactly the same projection for increments and full recalculation.
CREATE OR REPLACE PROCEDURE a_accounting_append_ed(reg a_accounting_register_binding, records anyarray, published boolean DEFAULT false)
LANGUAGE plpgsql AS $$
DECLARE
    padj boolean := reg.period_adjustment_length > 0;
    side integer;
    slots jsonb;
    src text:=CASE WHEN published THEN format('%I.%I',current_schema(),reg.table_name) ELSE 'unnest($1)' END;
BEGIN
    FOR side IN 0..(CASE WHEN reg.correspondence THEN 1 ELSE 0 END) LOOP
        slots := CASE WHEN NOT reg.correspondence THEN reg.ext_slots_single
                      WHEN side = 0 THEN reg.ext_slots_dr ELSE reg.ext_slots_cr END;
        EXECUTE format(
            'INSERT INTO %I.%I ("period$", %s "recorder$", "rn$", %s "kind$", "val$") '
            'SELECT r."period$", %s r."recorder$", r."rn$", %s v.kind, v.val '
            'FROM %s r CROSS JOIN LATERAL (VALUES %s) v(kind,val) '
            'WHERE NOT a_accounting_is_empty_ref(v.kind)',
            current_schema(), reg.table_name || '$ed',
            CASE WHEN padj THEN '"period_adjustment$", ' ELSE '' END,
            CASE WHEN reg.correspondence THEN '"correspond$", ' ELSE '' END,
            CASE WHEN padj THEN 'coalesce(r."period_adjustment$", 0),' ELSE '' END,
            CASE WHEN reg.correspondence THEN side || '::smallint,' ELSE '' END,
            src, a_accounting_slot_values(slots)
        ) USING records;
    END LOOP;
    EXECUTE format(
        'INSERT INTO %I.%I ("period$", %s "recorder$", "rn$", %s "kind$", "val$") '
        'SELECT r."period$", %s r."recorder$", r."rn$", %s k."kind$", k."val$" '
        'FROM %s k JOIN %s r USING ("recorder$","rn$")',
        current_schema(),reg.table_name || '$ed',
        CASE WHEN padj THEN '"period_adjustment$", ' ELSE '' END,
        CASE WHEN reg.correspondence THEN '"correspond$", ' ELSE '' END,
        CASE WHEN padj THEN 'coalesce(r."period_adjustment$", 0),' ELSE '' END,
        CASE WHEN reg.correspondence THEN 'k."side$",' ELSE '' END,
        a_accounting_key_relation(reg),src
    ) USING records;
END;
$$;
REVOKE ALL ON PROCEDURE a_accounting_append_ed(a_accounting_register_binding, anyarray, boolean) FROM PUBLIC, r1_runtime;

-- When a loaded set lacks positions, an incremental subtraction sees the
-- stored ED keys (SQL NULL for an omitted key). Addition sees incoming keys
-- (Undefined for an omitted key). A rebuild reads only the actual journal.
CREATE OR REPLACE FUNCTION a_accounting_key_delta(
    reg a_accounting_register_binding, incoming boolean
) RETURNS text LANGUAGE plpgsql STABLE AS $$
DECLARE
    side integer;
    slots jsonb;
    account_col name;
    joins text := '';
    columns_by_name jsonb := '{}';
    cols text;
    join_side text;
    key_source text;
    val_expr text;
BEGIN
    key_source := CASE WHEN incoming THEN a_accounting_key_relation(reg)
        ELSE format('%I.%I',current_schema(),reg.table_name||'$ed') END;
    val_expr := CASE WHEN incoming THEN format(
        'coalesce(k."val$",jsonb_populate_record(NULL::%I.%I,''{}''))',current_schema(),reg.ext_dim_union_type_name)
        ELSE 'k."val$"' END;
    FOR side IN 0..(CASE WHEN reg.correspondence THEN 1 ELSE 0 END) LOOP
        slots := CASE WHEN NOT reg.correspondence THEN reg.ext_slots_single
                      WHEN side=0 THEN reg.ext_slots_dr ELSE reg.ext_slots_cr END;
        account_col := CASE WHEN NOT reg.correspondence THEN 'account$'
                      WHEN side=0 THEN 'account_dr$' ELSE 'account_cr$' END;
        join_side := CASE WHEN incoming THEN ' AND k."side$"='||side
                      WHEN reg.correspondence THEN ' AND k."correspond$"='||side ELSE '' END;
        joins := joins || format(
            ' LEFT JOIN LATERAL (SELECT array_agg(%s ORDER BY e.line_no) vals '
            'FROM a_accounting_account_ext_dim e LEFT JOIN %s k ON k."recorder$"=r."recorder$" '
            'AND k."rn$"=r."rn$" AND k."kind$"=e.kind_ref%s '
            'WHERE e.coa_type_id=%L AND e.account_ref=r.%I) d%s ON true',
            val_expr,key_source,join_side,reg.coa_type_id,account_col,side);
        columns_by_name := columns_by_name || (
            SELECT jsonb_object_agg(s->>'val_col',format('d%s.vals[%s]',side,s->>'slot'))
            FROM jsonb_array_elements(slots) s);
    END LOOP;
    SELECT string_agg(format('%s AS %I',coalesce(columns_by_name->>a.attname::text,
                    format('r.%I',a.attname)),a.attname),',' ORDER BY a.attnum)
    INTO cols FROM pg_attribute a WHERE a.attrelid=format('%I.%I',current_schema(),reg.table_name)::regclass AND a.attnum>0 AND NOT a.attisdropped;
    RETURN format('SELECT (%s)::smallint AS _sign,%s FROM %s r%s',CASE WHEN incoming THEN 1 ELSE -1 END,cols,
        CASE WHEN incoming THEN 'unnest($2)' ELSE 'unnest($1)' END,joins);
END;
$$;
REVOKE ALL ON FUNCTION a_accounting_key_delta(a_accounting_register_binding,boolean) FROM PUBLIC,r1_runtime;

-- An exact repeat of the whole loaded set has no delta, even when the
-- physical positions differ from the input. Compare typed values, not sums.
CREATE OR REPLACE FUNCTION a_accounting_keys_unchanged(
    reg a_accounting_register_binding, prev anyarray, next_rows anyarray
) RETURNS boolean LANGUAGE plpgsql STABLE STRICT AS $$
DECLARE
    matches boolean;
BEGIN
    EXECUTE format(
        'WITH old_keys AS (SELECT e."recorder$",e."rn$",%s AS "side$",e."kind$",e."val$" '
        'FROM %I.%I e JOIN %s r USING ("recorder$","rn$")), '
        'new_keys AS (SELECT k.* FROM %s k JOIN %s r USING ("recorder$","rn$")) '
        'SELECT NOT EXISTS (SELECT FROM %s p FULL JOIN %s n USING ("recorder$","rn$") '
        ' WHERE to_jsonb(p) IS DISTINCT FROM to_jsonb(n)) '
        'AND NOT EXISTS (SELECT FROM old_keys p FULL JOIN new_keys n USING ("recorder$","rn$","side$","kind$") '
        ' WHERE p."kind$" IS NULL OR n."kind$" IS NULL OR p."val$" IS DISTINCT FROM n."val$")',
        CASE WHEN reg.correspondence THEN 'e."correspond$"' ELSE '0::smallint' END,
        current_schema(),reg.table_name||'$ed','unnest($1)',a_accounting_key_relation(reg),
        'unnest($2)','unnest($1)','unnest($2)')
    INTO matches USING prev,next_rows;
    RETURN matches;
END;
$$;
REVOKE ALL ON FUNCTION a_accounting_keys_unchanged(a_accounting_register_binding,anyarray,anyarray) FROM PUBLIC,r1_runtime;

-- Incremental write hook invoked inside a_call_write_recorder_register.
DROP PROCEDURE IF EXISTS a_accounting_apply_write CASCADE;
CREATE OR REPLACE PROCEDURE a_accounting_apply_write(
    in_type_id text,
    previous_rows anyarray,
    proposed_rows anyarray,
    in_partition integer
) LANGUAGE plpgsql AS $$
DECLARE
    reg a_accounting_register_binding%ROWTYPE;
    opt a_accounting_register_options%ROWTYPE;
    ed_rel name;
    del_src text;
    sources text[] := '{}';
    old_keys_only boolean;
    new_keys_only boolean;
    earliest timestamp;
BEGIN
    SELECT * INTO STRICT reg FROM a_accounting_register_binding WHERE type_id = in_type_id;
    SELECT * INTO STRICT opt FROM a_accounting_register_options WHERE type_id = in_type_id;

    -- Read ED before replacing it. Disabled totals still require an up-to-date ED.
    IF opt.use_totals THEN
        old_keys_only := a_accounting_unresolved(reg,previous_rows);
        new_keys_only := a_accounting_unresolved(reg,proposed_rows);
        IF old_keys_only IS TRUE AND new_keys_only IS TRUE AND a_accounting_keys_unchanged(reg,previous_rows,proposed_rows) THEN RETURN; END IF;
        IF previous_rows IS NOT NULL THEN
            sources := array_append(sources, CASE WHEN old_keys_only THEN a_accounting_key_delta(reg,false)
                ELSE 'SELECT (-1)::smallint AS _sign, o.* FROM unnest($1) o' END);
        END IF;
        IF proposed_rows IS NOT NULL THEN
            sources := array_append(sources, CASE WHEN new_keys_only THEN a_accounting_key_delta(reg,true)
                ELSE 'SELECT 1::smallint AS _sign, n.* FROM unnest($2) n' END);
        END IF;
        IF cardinality(sources) > 0 THEN
            CALL a_accounting_apply_delta_sources(
                reg,
                array_to_string(sources, ' UNION ALL '),
                'incremental',
                opt.min_calculated_period,
                opt.last_period,
                opt.actual_period,
                opt.last_period > '0001-01-01 00:00:00'::timestamp,
                in_partition,previous_rows,proposed_rows
            );
        END IF;
    ELSE
        -- While totals are disabled, the oldest affected active month can
        -- come from either half of a replacement, including an empty new set.
        SELECT date_trunc('month',min(r."period$")) INTO earliest
        FROM unnest(previous_rows || proposed_rows) r WHERE r."active$";
        IF earliest < opt.min_period THEN
            UPDATE a_accounting_register_options SET min_period = earliest
                WHERE type_id = in_type_id AND min_period > earliest AND NOT use_totals;
        END IF;
    END IF;

    IF reg.max_ext_dimension_count > 0 AND reg.plan_ref_domain IS NOT NULL AND reg.ext_dim_union_type_name IS NOT NULL THEN
        ed_rel := (reg.table_name || '$ed')::name;
        IF previous_rows IS NOT NULL THEN
            del_src:='SELECT DISTINCT "recorder$", "rn$" FROM unnest($1)';
            EXECUTE format('DELETE FROM %I.%I ed USING (%s) old_k WHERE ed."recorder$" = old_k."recorder$" AND ed."rn$" = old_k."rn$"',
                current_schema(), ed_rel, del_src) USING previous_rows;
        END IF;
        IF proposed_rows IS NOT NULL THEN
            CALL a_accounting_append_ed(reg, proposed_rows);
        END IF;
    END IF;
END;
$$;
REVOKE ALL ON PROCEDURE a_accounting_apply_write(text, anyarray, anyarray, integer) FROM PUBLIC, r1_runtime;

-- Full rebuild of normalized ExtDimensions index R$ed from the main accounting register table.
CREATE OR REPLACE PROCEDURE a_accounting_rebuild_ed(in_type_id text)
LANGUAGE plpgsql AS $$
DECLARE
    reg a_accounting_register_binding%ROWTYPE;
    ed_rel name;
BEGIN
    SELECT * INTO STRICT reg FROM a_accounting_register_binding WHERE type_id = in_type_id;
    EXECUTE format('LOCK TABLE %I.%I IN SHARE ROW EXCLUSIVE MODE', current_schema(), reg.table_name);
    IF reg.max_ext_dimension_count <= 0 OR reg.plan_ref_domain IS NULL OR reg.ext_dim_union_type_name IS NULL THEN
        RETURN;
    END IF;
    ed_rel := (reg.table_name || '$ed')::name;
    IF to_regclass(format('%I.%I', current_schema(), ed_rel)) IS NULL THEN
        RETURN;
    END IF;
    -- Recalculation must leave the previous committed image readable.
    -- The register lock already excludes concurrent writes during the rebuild.
    EXECUTE format('DELETE FROM %I.%I', current_schema(), ed_rel);
    EXECUTE format('CALL %I.a_accounting_append_ed($1,NULL::%I.%I[],true)',
        current_schema(),current_schema(),reg.table_name) USING reg;
END;
$$;
REVOKE ALL ON PROCEDURE a_accounting_rebuild_ed(text) FROM PUBLIC, r1_runtime;

-- Full/partial rebuild of accounting totals tables and pruning of zero rows.
-- Metadata edits refresh ED even while ordinary recalculation is disabled.
CREATE OR REPLACE PROCEDURE a_accounting_refresh_periods(
    in_type_id text,
    in_from timestamp without time zone,
    in_to timestamp without time zone,
    in_action text
) LANGUAGE plpgsql AS $$
DECLARE
    reg a_accounting_register_binding%ROWTYPE;
    opt a_accounting_register_options%ROWTYPE;
    k integer;
    rel name;
    eff_from timestamp without time zone;
    eff_to timestamp without time zone;
    present_ts constant timestamp without time zone := '3999-11-01 00:00:00'::timestamp;
    recalc_present boolean;
BEGIN
    SELECT * INTO STRICT reg FROM a_accounting_register_binding WHERE type_id = in_type_id;
    EXECUTE format('LOCK TABLE %I.%I IN SHARE ROW EXCLUSIVE MODE', current_schema(), reg.table_name);
    SELECT * INTO STRICT opt FROM a_accounting_register_options WHERE type_id = in_type_id FOR UPDATE;

    IF in_action IS NULL OR in_action NOT IN ('recalc', 'metadata') THEN
        RAISE EXCEPTION 'Invalid accounting totals operation';
    END IF;
    IF in_action = 'recalc' AND NOT opt.use_totals THEN
        RAISE EXCEPTION 'Use of totals disabled';
    END IF;
    IF in_from IS NULL AND in_to IS NULL THEN
        CALL a_accounting_rebuild_ed(in_type_id);
        IF in_action = 'metadata' AND NOT opt.use_totals THEN
            -- Changing account masks invalidates the entire disabled range.
            UPDATE a_accounting_register_options SET min_period = timestamp '0001-01-01'
                WHERE type_id = in_type_id AND min_period > timestamp '0001-01-01';
            RETURN;
        END IF;
        FOR k IN 0..reg.max_ext_dimension_count LOOP
            rel := (reg.table_name || '$at' || k)::name;
            EXECUTE format('DELETE FROM %I.%I', current_schema(), rel);
        END LOOP;
        IF reg.correspondence THEN
            EXECUTE format('DELETE FROM %I.%I', current_schema(), reg.table_name || '$ct');
        END IF;
        CALL a_accounting_apply_delta_sources(
            reg,
            format('SELECT 1::smallint AS _sign, m.* FROM %I.%I m', current_schema(), reg.table_name),
            'rebuild',
            opt.min_calculated_period,
            opt.last_period,
            opt.actual_period,
            opt.last_period > '0001-01-01 00:00:00'::timestamp
        );
        UPDATE a_accounting_register_options SET needs_full_rebuild = false WHERE type_id = in_type_id;
        RETURN;
    END IF;

    IF in_action <> 'recalc' THEN RAISE EXCEPTION 'Expected a full refresh'; END IF;
    -- Bounded month range recalculation [eff_from .. eff_to] (preserving months > eff_to when in_to IS NOT NULL)
    eff_from := greatest(coalesce(date_trunc('month', in_from), opt.min_calculated_period), opt.min_calculated_period);
    eff_to := least(coalesce(date_trunc('month', in_to), opt.last_period), opt.last_period);
    recalc_present := (in_to IS NULL) AND opt.actual_period;
    IF eff_to < eff_from OR opt.last_period <= '0001-01-01 00:00:00'::timestamp THEN
        IF recalc_present THEN
            CALL a_accounting_recalc_present_totals(in_type_id);
        END IF;
        RETURN;
    END IF;

    FOR k IN 0..reg.max_ext_dimension_count LOOP
        rel := (reg.table_name || '$at' || k)::name;
        EXECUTE format('DELETE FROM %I.%I WHERE "period$" BETWEEN $1 AND $2', current_schema(), rel)
            USING eff_from, eff_to;
    END LOOP;
    IF reg.correspondence THEN
        EXECUTE format('DELETE FROM %I.%I WHERE "period$" BETWEEN $1 AND $2', current_schema(), reg.table_name || '$ct')
            USING eff_from, eff_to;
    END IF;

    CALL a_accounting_apply_delta_sources(
        reg,
        format('SELECT 1::smallint AS _sign, m.* FROM %I.%I m WHERE m."period$" < (%L::timestamp + interval ''1 month'')',
            current_schema(), reg.table_name, eff_to),
        'rebuild',
        eff_from,
        eff_to,
        false,
        true
    );
    IF recalc_present THEN
        CALL a_accounting_recalc_present_totals(in_type_id);
    END IF;
END;
$$;
REVOKE ALL ON PROCEDURE a_accounting_refresh_periods(text, timestamp without time zone, timestamp without time zone, text) FROM PUBLIC, r1_runtime;

CREATE OR REPLACE PROCEDURE a_accounting_recalc_totals_for_period(
    in_type_id text,
    in_from timestamp without time zone DEFAULT NULL,
    in_to timestamp without time zone DEFAULT NULL
) LANGUAGE plpgsql AS $$
BEGIN
    CALL a_accounting_refresh_periods(in_type_id, in_from, in_to, 'recalc');
END;
$$;
REVOKE ALL ON PROCEDURE a_accounting_recalc_totals_for_period(text, timestamp without time zone, timestamp without time zone) FROM PUBLIC, r1_runtime;

CREATE OR REPLACE PROCEDURE a_accounting_recalc_totals(in_type_id text)
LANGUAGE plpgsql AS $$
BEGIN
    CALL a_accounting_recalc_totals_for_period(in_type_id, NULL, NULL);
END;
$$;
REVOKE ALL ON PROCEDURE a_accounting_recalc_totals(text) FROM PUBLIC, r1_runtime;

-- Add the opening balance to new months, summing physical splitters first.
-- Current totals already include the last month's movements in their source.
CREATE OR REPLACE PROCEDURE a_accounting_carry_forward(
    reg a_accounting_register_binding,
    in_anchor timestamp without time zone,
    in_begin timestamp without time zone,
    in_end timestamp without time zone,
    in_include_turnover boolean
)
LANGUAGE plpgsql AS $$
DECLARE
    k integer;
    i integer;
    rel name;
    dim jsonb;
    res jsonb;
    key_cols text[];
    res_cols text[];
    sum_res text[];
    carry_expr text;
    nonzero text[];
    zero_checks text[];
BEGIN
    FOR k IN 0..reg.max_ext_dimension_count LOOP
        rel := (reg.table_name || '$at' || k)::name;
        key_cols := ARRAY['"account$"'];
        FOR dim IN SELECT value FROM jsonb_array_elements(reg.dimensions) LOOP
            key_cols := key_cols || format('%I', dim->>'col');
        END LOOP;
        IF k > 0 THEN
            FOR i IN 1..k LOOP
                key_cols := key_cols || format('%I', 'val' || i || '$');
            END LOOP;
        END IF;
        res_cols := '{}'; sum_res := '{}';
        nonzero := '{}';
        zero_checks := '{}';
        FOR res IN SELECT value FROM jsonb_array_elements(reg.resources) LOOP
            res_cols := res_cols || format('%I', res->>'col');
            zero_checks := zero_checks || format('%I = 0', res->>'col');
            IF in_include_turnover THEN
                zero_checks := zero_checks || format('%I = 0 AND %I = 0 AND %I = 0',
                    regexp_replace(res->>'col', '[$]$', '') || '_turnover_dt$',
                    regexp_replace(res->>'col', '[$]$', '') || '_turnover_ct$',
                    regexp_replace(res->>'col', '[$]$', '') || '_turnover$');
            END IF;
            carry_expr := format('coalesce(%I,0)', res->>'col');
            IF in_include_turnover THEN
                carry_expr := carry_expr || format(' + coalesce(%I,0)', regexp_replace(res->>'col', '[$]$', '') || '_turnover$');
            END IF;
            sum_res := sum_res || format('sum(%s)::numeric(21,%s) AS %I', carry_expr, res->>'precision', res->>'col');
            nonzero := nonzero || format('sum(%s) <> 0', carry_expr);
        END LOOP;
        EXECUTE format(
            'WITH seed AS ('
            ' SELECT %1$s, %2$s FROM %3$I.%4$I WHERE "period$" = $1 '
            ' GROUP BY %1$s HAVING %5$s'
            '), agg AS (SELECT slot.p AS "period$", %1$s, %6$s FROM seed '
            ' CROSS JOIN generate_series($2::timestamp,$3::timestamp,interval ''1 month'') slot(p)) ',
            array_to_string(key_cols, ', '), array_to_string(sum_res, ', '), current_schema(), rel,
            array_to_string(nonzero, ' OR '), array_to_string(res_cols, ', ')
        ) || a_accounting_accumulate_sql(rel, ARRAY['"period$"'] || key_cols, res_cols, reg.enable_totals_splitting)
        USING in_anchor, in_begin, in_end;
        -- Later opening balances may exactly cancel the carried amount.
        -- A zero balance alone does not make the month's turnover disposable.
        IF NOT in_include_turnover OR in_end > in_begin THEN
            EXECUTE format(
                'DELETE FROM %I.%I WHERE "period$" BETWEEN $1 AND $2 AND %s',
                current_schema(), rel, array_to_string(zero_checks, ' AND ')
            ) USING in_begin, in_end;
        END IF;
    END LOOP;
END;
$$;
REVOKE ALL ON PROCEDURE a_accounting_carry_forward(a_accounting_register_binding, timestamp without time zone, timestamp without time zone, timestamp without time zone, boolean) FROM PUBLIC, r1_runtime;

CREATE OR REPLACE PROCEDURE a_accounting_refresh_present(in_type_id text, in_explicit boolean)
LANGUAGE plpgsql AS $$
DECLARE
    reg a_accounting_register_binding%ROWTYPE;
    opt a_accounting_register_options%ROWTYPE;
    k integer;
    rel name;
    present_ts constant timestamp without time zone := '3999-11-01 00:00:00'::timestamp;
    use_seed boolean;
BEGIN
    SELECT * INTO STRICT reg FROM a_accounting_register_binding WHERE type_id = in_type_id;
    EXECUTE format('LOCK TABLE %I.%I IN SHARE ROW EXCLUSIVE MODE', current_schema(), reg.table_name);
    SELECT * INTO STRICT opt FROM a_accounting_register_options WHERE type_id = in_type_id FOR UPDATE;
    IF in_explicit AND NOT opt.use_totals THEN RAISE EXCEPTION 'Use of totals disabled'; END IF;

    FOR k IN 0..reg.max_ext_dimension_count LOOP
        rel := (reg.table_name || '$at' || k)::name;
        EXECUTE format('DELETE FROM %I.%I WHERE "period$" = $1', current_schema(), rel) USING present_ts;
    END LOOP;

    use_seed := opt.use_totals AND NOT opt.needs_full_rebuild AND opt.last_period > '0001-01-01 00:00:00'::timestamp;
    IF NOT use_seed THEN
        CALL a_accounting_apply_delta_sources(
            reg,
            format('SELECT 1::smallint AS _sign, m.* FROM %I.%I m', current_schema(), reg.table_name),
            'rebuild',
            opt.min_calculated_period,
            opt.last_period,
            true,
            false
        );
        RETURN;
    END IF;

    -- Fast incremental-from-last_period rebuild: movements >= opt.last_period + opening balances stored at opt.last_period
    CALL a_accounting_apply_delta_sources(
        reg,
        format('SELECT 1::smallint AS _sign, m.* FROM %I.%I m WHERE m."period$" >= %L::timestamp',
            current_schema(), reg.table_name, opt.last_period),
        'rebuild',
        opt.min_calculated_period,
        opt.last_period,
        true,
        false
    );

    CALL a_accounting_carry_forward(reg, opt.last_period, present_ts, present_ts, false);
END;
$$;
REVOKE ALL ON PROCEDURE a_accounting_refresh_present(text, boolean) FROM PUBLIC, r1_runtime;

CREATE OR REPLACE PROCEDURE a_accounting_recalc_present_totals(in_type_id text)
LANGUAGE plpgsql AS $$
BEGIN
    CALL a_accounting_refresh_present(in_type_id, true);
END;
$$;
REVOKE ALL ON PROCEDURE a_accounting_recalc_present_totals(text) FROM PUBLIC, r1_runtime;

-- Totals options management procedures

-- Shift a totals window without refreshing intersecting months or the
-- current balance. The caller holds both the register and options locks.
CREATE OR REPLACE PROCEDURE a_accounting_move_window(
    reg a_accounting_register_binding,
    opt a_accounting_register_options,
    in_start timestamp without time zone,
    in_finish timestamp without time zone
)
LANGUAGE plpgsql AS $$
DECLARE
    first_month timestamp;
    bottom timestamp;
    left_limit timestamp;
    right_start timestamp;
    source_sql text;
    anchor timestamp := opt.last_period;
    empty_date constant timestamp := '0001-01-01';
    present_ts constant timestamp := '3999-11-01';
    rel name;
    k integer;
BEGIN
    IF in_start > in_finish THEN
        RAISE EXCEPTION 'MinTotalsPeriod (%) cannot exceed MaxTotalsPeriod (%)', in_start, in_finish;
    END IF;
    IF opt.min_calculated_period = in_start AND opt.last_period = in_finish THEN RETURN; END IF;
    UPDATE a_accounting_register_options SET min_calculated_period = in_start, last_period = in_finish
     WHERE type_id = reg.type_id;

    EXECUTE format('SELECT date_trunc(''month'', min("period$")) FROM %I.%I', current_schema(), reg.table_name)
        INTO first_month;
    -- A disabled register can retain inaccessible slices even after the
    -- source becomes empty. Re-enabling totals will replace those slices.
    IF first_month IS NULL AND NOT opt.use_totals THEN RETURN; END IF;
    bottom := greatest(in_start, coalesce(first_month, present_ts));
    left_limit := least(opt.min_calculated_period - interval '1 month', in_finish);
    right_start := greatest(anchor + interval '1 month', bottom);
    FOR k IN 0..reg.max_ext_dimension_count + CASE WHEN reg.correspondence THEN 1 ELSE 0 END LOOP
        rel := (reg.table_name || CASE WHEN k > reg.max_ext_dimension_count THEN '$ct' ELSE '$at' || k END)::name;
        -- Leave the intersection intact. Inaccessible older data cannot be
        -- used as the source of an opening balance outside the old range.
        EXECUTE format(
            'DELETE FROM %I.%I WHERE "period$" <> $1 AND ("period$" < $2 OR "period$" > $3)',
            current_schema(), rel
        ) USING present_ts, greatest(in_start, opt.min_calculated_period), least(in_finish, anchor);
    END LOOP;
    IF first_month IS NULL OR in_finish = empty_date OR in_finish < bottom THEN RETURN; END IF;
    IF bottom <= left_limit THEN
        source_sql := format(
            'SELECT 1::smallint AS _sign, m.* FROM %I.%I m WHERE m."period$" < %L::timestamp',
            current_schema(), reg.table_name, left_limit + interval '1 month');
        CALL a_accounting_apply_delta_sources(reg, source_sql, 'rebuild', bottom, left_limit, false, true);
    END IF;
    IF right_start <= in_finish THEN
        source_sql := format(
            'SELECT 1::smallint AS _sign, m.* FROM %I.%I m WHERE m."period$" < %L::timestamp',
            current_schema(), reg.table_name, in_finish + interval '1 month');
        IF anchor >= bottom THEN
            source_sql := source_sql || format(' AND m."period$" >= %L::timestamp', right_start);
        END IF;
        -- Rebuild inserts into an empty range. Accumulate its opening seed
        -- afterwards because a new month's turnover can use the same key.
        CALL a_accounting_apply_delta_sources(reg, source_sql, 'rebuild', right_start, in_finish, false, true);
        IF anchor >= bottom THEN
            CALL a_accounting_carry_forward(reg, anchor, right_start, in_finish, true);
        END IF;
    END IF;
END;
$$;
REVOKE ALL ON PROCEDURE a_accounting_move_window(a_accounting_register_binding, a_accounting_register_options, timestamp without time zone, timestamp without time zone) FROM PUBLIC, r1_runtime;

CREATE OR REPLACE PROCEDURE a_accounting_set_max_totals_period(in_type_id text, in_period timestamp without time zone)
LANGUAGE plpgsql AS $$
DECLARE
    reg a_accounting_register_binding%ROWTYPE;
    target_month timestamp without time zone;
    opt a_accounting_register_options%ROWTYPE;
BEGIN
    IF in_period IS NULL THEN RAISE EXCEPTION 'MaxTotalsPeriod cannot be NULL'; END IF;
    target_month := date_trunc('month', in_period);
    SELECT * INTO STRICT reg FROM a_accounting_register_binding WHERE type_id = in_type_id;
    EXECUTE format('LOCK TABLE %I.%I IN SHARE ROW EXCLUSIVE MODE', current_schema(), reg.table_name);
    SELECT * INTO STRICT opt FROM a_accounting_register_options WHERE type_id = in_type_id FOR UPDATE;
    CALL a_accounting_move_window(reg, opt, opt.min_calculated_period, target_month);
END;
$$;

CREATE OR REPLACE PROCEDURE a_accounting_set_min_totals_period(in_type_id text, in_period timestamp without time zone)
LANGUAGE plpgsql AS $$
DECLARE
    reg a_accounting_register_binding%ROWTYPE;
    opt a_accounting_register_options%ROWTYPE;
    target_month timestamp without time zone;
BEGIN
    IF in_period IS NULL THEN RAISE EXCEPTION 'MinTotalsPeriod cannot be NULL'; END IF;
    target_month := date_trunc('month', in_period);
    SELECT * INTO STRICT reg FROM a_accounting_register_binding WHERE type_id = in_type_id;
    EXECUTE format('LOCK TABLE %I.%I IN SHARE ROW EXCLUSIVE MODE', current_schema(), reg.table_name);
    SELECT * INTO STRICT opt FROM a_accounting_register_options WHERE type_id = in_type_id FOR UPDATE;
    CALL a_accounting_move_window(reg, opt, target_month, opt.last_period);
END;
$$;

CREATE OR REPLACE PROCEDURE a_accounting_set_min_and_max_totals_periods(
    in_type_id text, in_min timestamp without time zone, in_max timestamp without time zone
) LANGUAGE plpgsql AS $$
DECLARE
    reg a_accounting_register_binding%ROWTYPE;
    min_m timestamp without time zone;
    max_m timestamp without time zone;
    opt a_accounting_register_options%ROWTYPE;
BEGIN
    IF in_min IS NULL OR in_max IS NULL THEN RAISE EXCEPTION 'MinTotalsPeriod and MaxTotalsPeriod cannot be NULL'; END IF;
    min_m := date_trunc('month', in_min);
    max_m := date_trunc('month', in_max);
    IF min_m > max_m THEN RAISE EXCEPTION 'MinTotalsPeriod cannot exceed MaxTotalsPeriod'; END IF;
    SELECT * INTO STRICT reg FROM a_accounting_register_binding WHERE type_id = in_type_id;
    EXECUTE format('LOCK TABLE %I.%I IN SHARE ROW EXCLUSIVE MODE', current_schema(), reg.table_name);
    SELECT * INTO STRICT opt FROM a_accounting_register_options WHERE type_id = in_type_id FOR UPDATE;
    CALL a_accounting_move_window(reg, opt, min_m, max_m);
END;
$$;

CREATE OR REPLACE PROCEDURE a_accounting_set_present_totals_using(in_type_id text, in_use boolean)
LANGUAGE plpgsql AS $$
DECLARE
    reg a_accounting_register_binding%ROWTYPE;
    opt a_accounting_register_options%ROWTYPE;
    k integer;
    present_ts constant timestamp without time zone := '3999-11-01 00:00:00'::timestamp;
BEGIN
    SELECT * INTO STRICT reg FROM a_accounting_register_binding WHERE type_id = in_type_id;
    EXECUTE format('LOCK TABLE %I.%I IN SHARE ROW EXCLUSIVE MODE', current_schema(), reg.table_name);
    SELECT * INTO STRICT opt FROM a_accounting_register_options WHERE type_id = in_type_id FOR UPDATE;
    IF opt.actual_period = coalesce(in_use, false) THEN RETURN; END IF;
    UPDATE a_accounting_register_options SET actual_period = coalesce(in_use, false) WHERE type_id = in_type_id;
    IF NOT coalesce(in_use, false) THEN
        FOR k IN 0..reg.max_ext_dimension_count LOOP
            EXECUTE format('DELETE FROM %I.%I WHERE "period$" = $1', current_schema(), reg.table_name || '$at' || k) USING present_ts;
        END LOOP;
    ELSE
        CALL a_accounting_refresh_present(in_type_id, false);
    END IF;
END;
$$;

CREATE OR REPLACE PROCEDURE a_accounting_set_totals_using(in_type_id text, in_use boolean)
LANGUAGE plpgsql AS $$
DECLARE
    reg a_accounting_register_binding%ROWTYPE;
    opt a_accounting_register_options%ROWTYPE;
BEGIN
    SELECT * INTO STRICT reg FROM a_accounting_register_binding WHERE type_id = in_type_id;
    EXECUTE format('LOCK TABLE %I.%I IN SHARE ROW EXCLUSIVE MODE', current_schema(), reg.table_name);
    SELECT * INTO STRICT opt FROM a_accounting_register_options WHERE type_id = in_type_id FOR UPDATE;
    IF opt.use_totals = coalesce(in_use, false) THEN RETURN; END IF;
    UPDATE a_accounting_register_options
       SET use_totals = coalesce(in_use, false),
           min_period = CASE WHEN in_use THEN min_period ELSE timestamp '3999-11-01' END
     WHERE type_id = in_type_id;
    -- Stale rows are inaccessible while disabled. On re-enable, incorporate
    -- every movement saved during the disabled interval before returning.
    IF in_use THEN CALL a_accounting_recalc_totals(in_type_id); END IF;
END;
$$;

CREATE OR REPLACE PROCEDURE a_accounting_set_totals_splitting_mode(in_type_id text, in_use boolean)
LANGUAGE plpgsql AS $$
DECLARE
    reg a_accounting_register_binding%ROWTYPE;
    opt a_accounting_register_options%ROWTYPE;
BEGIN
    SELECT * INTO STRICT reg FROM a_accounting_register_binding WHERE type_id = in_type_id;
    EXECUTE format('LOCK TABLE %I.%I IN SHARE ROW EXCLUSIVE MODE', current_schema(), reg.table_name);
    SELECT * INTO STRICT opt FROM a_accounting_register_options WHERE type_id = in_type_id FOR UPDATE;
    UPDATE a_accounting_register_options SET use_splitter = coalesce(in_use, false) WHERE type_id = in_type_id;
END;
$$;

CREATE OR REPLACE FUNCTION a_accounting_get_totals_state(in_type_id text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER AS $$
DECLARE
    reg_oid oid;
    reg a_accounting_register_binding%ROWTYPE;
    opt a_accounting_register_options%ROWTYPE;
BEGIN
    SELECT m.class_oid INTO reg_oid
      FROM a_type_map m
     WHERE m.id = in_type_id AND m.t_typ = 't' AND m.typ = 'md_accounting_register';
    IF reg_oid IS NULL THEN
        RAISE EXCEPTION 'Accounting register % is unavailable', in_type_id;
    END IF;
    IF (current_setting('role') = 'r1_runtime' OR session_user = 'r1_runtime')
       AND NOT has_table_privilege('r1_runtime', reg_oid, 'SELECT') THEN
        RAISE EXCEPTION 'Register is unavailable' USING ERRCODE = 'insufficient_privilege';
    END IF;
    SELECT * INTO STRICT reg FROM a_accounting_register_binding WHERE type_id = in_type_id;
    SELECT * INTO STRICT opt FROM a_accounting_register_options WHERE type_id = in_type_id;
    RETURN jsonb_build_object(
        'type_id', in_type_id,
        'totals_using', opt.use_totals,
        'present_totals_using', opt.actual_period,
        'totals_period', CASE WHEN opt.last_period > '0001-01-01 00:00:00'::timestamp
            THEN to_char(opt.last_period + interval '1 month' - interval '1 second', 'YYYY-MM-DD"T"HH24:MI:SS') ELSE '' END,
        'min_totals_period', CASE WHEN opt.min_calculated_period > '0001-01-01 00:00:00'::timestamp
            THEN to_char(opt.min_calculated_period, 'YYYY-MM-DD"T"HH24:MI:SS') ELSE '' END,
        'splitting_mode', opt.use_splitter AND reg.enable_totals_splitting,
        'stored_use_splitter', opt.use_splitter,
        'metadata_enable_totals_splitting', reg.enable_totals_splitting
    );
END;
$$;
DO $path$ BEGIN
    EXECUTE format('ALTER FUNCTION %1$I.a_accounting_get_totals_state(text) SET search_path = pg_catalog, %1$I, pg_temp', current_schema());
END $path$;
REVOKE ALL ON FUNCTION a_accounting_get_totals_state(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION a_accounting_get_totals_state(text) TO r1_runtime;
REVOKE ALL ON PROCEDURE
    a_accounting_set_max_totals_period(text, timestamp without time zone),
    a_accounting_set_min_totals_period(text, timestamp without time zone),
    a_accounting_set_min_and_max_totals_periods(text, timestamp without time zone, timestamp without time zone),
    a_accounting_set_present_totals_using(text, boolean),
    a_accounting_set_totals_using(text, boolean),
    a_accounting_set_totals_splitting_mode(text, boolean)
FROM PUBLIC, r1_runtime;

-- RLS projection from Charts of Accounts onto cache tables, and from accounting registers onto $ed, $at0..$atM, $ct + pending rebuilds.
CREATE OR REPLACE PROCEDURE a_accounting_drop_projected_policies()
LANGUAGE plpgsql AS $$
DECLARE
    proj record;
BEGIN
    -- Only the publication registry grants ownership. Names alone are
    -- insufficient: an independent policy may use a similar prefix.
    FOR proj IN
        SELECT target_table, policy_name FROM a_accounting_coa_policy_projection
        UNION ALL
        SELECT aux_rel, policy_name FROM a_accounting_policy_projection
        ORDER BY 1, 2
    LOOP
        IF to_regclass(format('%I.%I', current_schema(), proj.target_table)) IS NOT NULL THEN
            EXECUTE format('DROP POLICY IF EXISTS %I ON %I.%I', proj.policy_name, current_schema(), proj.target_table);
        END IF;
    END LOOP;
    DELETE FROM a_accounting_coa_policy_projection;
    DELETE FROM a_accounting_policy_projection;
    DELETE FROM a_accounting_policy_eligibility;
END;
$$;
REVOKE ALL ON PROCEDURE a_accounting_drop_projected_policies() FROM PUBLIC, r1_runtime;

-- Only the explicit, managed SELECT grant on both sources permits the
-- compiler to omit its two group probes. Verify the effective PostgreSQL
-- objects, including policy changes made by configuration hooks.
CREATE OR REPLACE PROCEDURE a_accounting_verify_unconditional_reads()
LANGUAGE plpgsql AS $$
DECLARE
    source_name text;
    source_oid oid;
BEGIN
    FOR source_name IN
        SELECT DISTINCT x.name
        FROM a_accounting_binding_store s
        JOIN a_accounting_register_binding b ON s.bindings->'register'->b.type_id->'unconditional_read' = 'true'::jsonb
        CROSS JOIN LATERAL (VALUES (b.table_name), (b.coa_table)) x(name)
        WHERE s.id=1
    LOOP
        source_oid := to_regclass(format('%I.%I',current_schema(),source_name));
        IF NOT EXISTS (
            SELECT FROM pg_catalog.pg_class c
            WHERE c.oid=source_oid AND c.relrowsecurity AND NOT c.relforcerowsecurity
              AND has_table_privilege('r1_runtime',c.oid,'SELECT')
              AND (SELECT count(*)=1 AND bool_and(p.polcmd='r' AND p.polpermissive
                   AND p.polroles=ARRAY['r1_runtime'::regrole::oid]
                   AND pg_catalog.pg_get_expr(p.polqual,p.polrelid)='true')
                   FROM pg_catalog.pg_policy p WHERE p.polrelid=c.oid AND p.polcmd IN ('r','*'))
        ) THEN
            RAISE EXCEPTION 'Unconditional accounting read is not granted on %',source_name;
        END IF;
    END LOOP;
END;
$$;
REVOKE ALL ON PROCEDURE a_accounting_verify_unconditional_reads() FROM PUBLIC, r1_runtime;

CREATE OR REPLACE PROCEDURE a_call_conf_publish_accounting_policies_and_rebuild()
LANGUAGE plpgsql AS $$
DECLARE
    coa a_accounting_coa_binding%ROWTYPE;
    reg a_accounting_register_binding%ROWTYPE;
    aux record;
    pol record;
    existing record;
    opt a_accounting_register_options%ROWTYPE;
    main_oid oid;
    aux_oid oid;
    has_rls boolean;
    force_rls boolean;
    roles_sql text;
    policy_name text;
    coa_pol_name text;
    v_eligible boolean;
    v_main_rls boolean;
    v_main_force boolean;
    v_aux_rls boolean;
    v_aux_force boolean;
    v_main_digest text;
    v_aux_digest text;
    v_dep_oids oid[];
    v_dep_sig text;
    tbl_name name;
    grants jsonb;
    unrestricted boolean;
    families text[];
BEGIN
    -- Also used when policies are refreshed without structural changes.
    CALL a_accounting_drop_projected_policies();
    CALL a_accounting_verify_unconditional_reads();
    SELECT bindings->'register' INTO grants FROM a_accounting_binding_store WHERE id=1;
    UPDATE a_accounting_register_options SET unfiltered_totals=NULL WHERE unfiltered_totals IS NOT NULL;

    FOR coa IN SELECT * FROM a_accounting_coa_binding ORDER BY coa_type_id LOOP
        IF to_regclass(format('%I.%I', current_schema(), coa.table_name)) IS NULL
           OR NOT has_table_privilege('r1_runtime', format('%I.%I', current_schema(), coa.table_name), 'SELECT') THEN
            CONTINUE;
        END IF;
        coa_pol_name := 'a_acc_coa_rls_' || md5(coa.coa_type_id);
        unrestricted := EXISTS (
            SELECT FROM a_accounting_register_binding b WHERE b.coa_type_id=coa.coa_type_id
              AND grants->b.type_id->'unconditional_read' = 'true'::jsonb);
        FOREACH tbl_name IN ARRAY ARRAY['a_accounting_account_meta'::name, 'a_accounting_account_ext_dim'::name] LOOP
            EXECUTE format(
                'CREATE POLICY %I ON %I.%I AS PERMISSIVE FOR SELECT TO r1_runtime USING (coa_type_id = %L%s)',
                coa_pol_name, current_schema(), tbl_name, coa.coa_type_id,
                CASE WHEN unrestricted THEN '' ELSE format(
                    ' AND EXISTS (SELECT 1 FROM %I.%I _c WHERE _c."ref$"::uuid = account_ref)',
                    current_schema(), coa.table_name) END
            );
            INSERT INTO a_accounting_coa_policy_projection(coa_type_id, target_table, policy_name)
            VALUES (coa.coa_type_id, tbl_name, coa_pol_name)
            ON CONFLICT DO NOTHING;
        END LOOP;
    END LOOP;

    FOR reg IN SELECT * FROM a_accounting_register_binding ORDER BY type_id LOOP
        unrestricted := grants->reg.type_id->'unconditional_read' = 'true'::jsonb;
        families := '{}';
        SELECT c.oid, c.relrowsecurity, c.relforcerowsecurity
          INTO STRICT main_oid, has_rls, force_rls
          FROM pg_catalog.pg_class c
          JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
         WHERE n.nspname = current_schema() AND c.relname = reg.table_name;

        FOR aux IN
            SELECT * FROM a_accounting_aux_relation WHERE register_type_id = reg.type_id ORDER BY rel_kind
        LOOP
            SELECT c.oid INTO aux_oid
              FROM pg_catalog.pg_class c
              JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
             WHERE n.nspname = current_schema() AND c.relname = aux.rel_name;
            IF aux_oid IS NULL THEN CONTINUE; END IF;

            SELECT polname INTO existing FROM pg_catalog.pg_policy WHERE polrelid = aux_oid ORDER BY polname LIMIT 1;
            IF FOUND THEN
                RAISE EXCEPTION 'Accounting auxiliary table % has an independent policy %', aux.rel_name, existing.polname;
            END IF;

            EXECUTE format('ALTER TABLE %I.%I ENABLE ROW LEVEL SECURITY', current_schema(), aux.rel_name);
            IF force_rls THEN
                EXECUTE format('ALTER TABLE %I.%I FORCE ROW LEVEL SECURITY', current_schema(), aux.rel_name);
            ELSE
                EXECUTE format('ALTER TABLE %I.%I NO FORCE ROW LEVEL SECURITY', current_schema(), aux.rel_name);
            END IF;

            IF unrestricted THEN
                policy_name := 'a_acc_rls_open';
                EXECUTE format('CREATE POLICY %I ON %I.%I AS PERMISSIVE FOR SELECT TO r1_runtime USING (true)',
                    policy_name, current_schema(), aux.rel_name);
                INSERT INTO a_accounting_policy_projection(register_type_id, aux_rel, policy_name)
                VALUES (reg.type_id, aux.rel_name, policy_name);
                IF aux.rel_kind = 'ct' THEN
                    families := array_append(families, 'ct');
                ELSIF aux.rel_kind ~ '^at[0-9]+$' THEN
                    families := array_append(families, CASE WHEN aux.rel_kind='at0' THEN 'at0' ELSE 'at_ext' END);
                END IF;
                CONTINUE;
            END IF;

            IF aux.rel_kind = 'ed' THEN
                policy_name := 'a_acc_rls_ed';
                EXECUTE format(
                    'CREATE POLICY %I ON %I.%I AS PERMISSIVE FOR SELECT TO PUBLIC '
                    'USING ((SELECT has_table_privilege(%L::regclass,''SELECT'')) AND '
                    'EXISTS (SELECT 1 FROM %I.%I _r WHERE _r."recorder$" = %I."recorder$" AND _r."rn$" = %I."rn$"))',
                    policy_name, current_schema(), aux.rel_name,
                    format('%I.%I',current_schema(),reg.table_name),
                    current_schema(), reg.table_name, aux.rel_name, aux.rel_name
                );
                INSERT INTO a_accounting_policy_projection(register_type_id, aux_rel, policy_name)
                VALUES (reg.type_id, aux.rel_name, policy_name)
                ON CONFLICT DO NOTHING;
            ELSIF has_rls AND a_accounting_aux_policy_projectable(main_oid, aux_oid) THEN
                BEGIN
                    FOR pol IN
                        SELECT * FROM pg_catalog.pg_policy
                         WHERE polrelid = main_oid AND polcmd IN ('r', '*')
                    LOOP
                        SELECT string_agg(
                            CASE WHEN role_id = 0 THEN 'PUBLIC' ELSE quote_ident(pg_get_userbyid(role_id)) END, ', '
                        ) INTO roles_sql FROM unnest(pol.polroles) role_id;
                        policy_name := 'a_acc_rls_' || md5(pol.polname);
                        EXECUTE format(
                            'CREATE POLICY %I ON %I.%I AS %s FOR SELECT TO %s USING (%s)',
                            policy_name, current_schema(), aux.rel_name,
                            CASE WHEN pol.polpermissive THEN 'PERMISSIVE' ELSE 'RESTRICTIVE' END,
                            roles_sql, pg_get_expr(pol.polqual, pol.polrelid)
                        );
                        INSERT INTO a_accounting_policy_projection(register_type_id, aux_rel, policy_name)
                        VALUES (reg.type_id, aux.rel_name, policy_name)
                        ON CONFLICT DO NOTHING;
                    END LOOP;
                EXCEPTION WHEN undefined_column OR undefined_table THEN
                    -- Non-portable policy rolls back the subtransaction block, leaving 0 policies (deny-all) on aux_rel.
                    DELETE FROM a_accounting_policy_projection
                     WHERE register_type_id = reg.type_id AND aux_rel = aux.rel_name;
                END;
            END IF;

            IF aux.rel_kind <> 'ed' THEN
                policy_name := 'a_acc_scope_valid';
                EXECUTE format(
                    'CREATE POLICY %I ON %I.%I AS %s FOR SELECT TO r1_runtime '
                    'USING ((SELECT %I.a_accounting_can_read_totals(%L::regclass, %L::regclass)))',
                    policy_name, current_schema(), aux.rel_name,
                    CASE WHEN has_rls THEN 'RESTRICTIVE' ELSE 'PERMISSIVE' END,
                    current_schema(), format('%I.%I',current_schema(),reg.table_name),
                    format('%I.%I',current_schema(),aux.rel_name)
                );
                INSERT INTO a_accounting_policy_projection(register_type_id, aux_rel, policy_name)
                VALUES (reg.type_id, aux.rel_name, policy_name);

                SELECT c.relrowsecurity, c.relforcerowsecurity INTO STRICT v_main_rls, v_main_force
                  FROM pg_catalog.pg_class c WHERE c.oid = main_oid;
                SELECT c.relrowsecurity, c.relforcerowsecurity INTO STRICT v_aux_rls, v_aux_force
                  FROM pg_catalog.pg_class c WHERE c.oid = aux_oid;
                v_eligible := a_accounting_totals_eligible_full(main_oid, aux_oid);
                SELECT coalesce(md5(string_agg(
                    format('%s|%L|%s|%s|%s|%L', p.oid, p.polname, p.polcmd, p.polpermissive,
                        coalesce(array_to_string(p.polroles::oid[], ','), ''), p.polqual::text),
                    E'\n' ORDER BY p.polname, p.oid
                )), '')
                  INTO v_main_digest
                  FROM pg_catalog.pg_policy p
                 WHERE p.polrelid = main_oid AND p.polcmd IN ('r', '*');
                SELECT coalesce(md5(string_agg(
                    format('%s|%L|%s|%s|%s|%L', p.oid, p.polname, p.polcmd, p.polpermissive,
                        coalesce(array_to_string(p.polroles::oid[], ','), ''), p.polqual::text),
                    E'\n' ORDER BY p.polname, p.oid
                )), '')
                  INTO v_aux_digest
                  FROM pg_catalog.pg_policy p
                 WHERE p.polrelid = aux_oid;
                SELECT coalesce(array_agg(DISTINCT ids[1]::oid ORDER BY ids[1]::oid), '{}'::oid[])
                  INTO v_dep_oids
                  FROM pg_catalog.pg_policy p
                 CROSS JOIN LATERAL regexp_matches(p.polqual::text, ':(?:funcid|opfuncid) ([0-9]+)', 'g') ids
                 WHERE p.polrelid = main_oid AND p.polcmd IN ('r', '*');
                v_dep_sig := a_accounting_policy_signature(reg.type_id,v_dep_oids);
                INSERT INTO a_accounting_policy_eligibility(
                    register_type_id, register_oid, aux_oid, rel_kind, eligible,
                    main_rls, main_force_rls, aux_rls, aux_force_rls,
                    main_policy_digest, aux_policy_digest, dep_func_oids, dep_func_sig
                ) VALUES (
                    reg.type_id, main_oid, aux_oid, aux.rel_kind, v_eligible,
                    v_main_rls, v_main_force, v_aux_rls, v_aux_force,
                    v_main_digest, v_aux_digest, v_dep_oids, v_dep_sig
                );
            END IF;
        END LOOP;

        IF unrestricted THEN
            IF families && ARRAY['at0','at_ext'] THEN families := array_append(families, 'at'); END IF;
            UPDATE a_accounting_register_options SET unfiltered_totals=ARRAY(
                SELECT DISTINCT f FROM unnest(families) f ORDER BY f) WHERE type_id=reg.type_id;
        END IF;
        SELECT * INTO STRICT opt FROM a_accounting_register_options WHERE type_id = reg.type_id;
        IF opt.needs_full_rebuild THEN
            IF opt.use_totals THEN
                CALL a_accounting_recalc_totals(reg.type_id);
            ELSE
                CALL a_accounting_rebuild_ed(reg.type_id);
                UPDATE a_accounting_register_options SET needs_full_rebuild = false WHERE type_id = reg.type_id;
            END IF;
        END IF;
    END LOOP;
END;
$$;
REVOKE ALL ON PROCEDURE a_call_conf_publish_accounting_policies_and_rebuild() FROM PUBLIC, r1_runtime;
