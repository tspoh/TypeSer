-- a_reset_publication_bindings installs the default until the validated binding is published.
CREATE OR REPLACE FUNCTION a_characteristic_bindings(in_kind text, in_type text) RETURNS jsonb
LANGUAGE sql IMMUTABLE AS $$
    SELECT CASE jsonb_typeof(b)
        WHEN 'array' THEN b
        WHEN 'object' THEN jsonb_build_array(b)
        ELSE '[]'::jsonb
    END
    FROM a_characteristic_binding(in_kind, in_type) AS b
$$;
REVOKE ALL ON FUNCTION a_characteristic_bindings(text,text) FROM PUBLIC,r1_runtime;

CREATE OR REPLACE FUNCTION a_characteristic_type_at_site(in_type text, in_site uuid) RETURNS boolean
LANGUAGE sql STABLE AS $$
    SELECT EXISTS (SELECT 1 FROM a_type_map WHERE id = in_type AND in_site = ANY(sites))
$$;

CREATE OR REPLACE FUNCTION a_characteristic_members_at_site(in_members jsonb, in_site uuid) RETURNS jsonb
LANGUAGE sql STABLE AS $$
    SELECT coalesce(jsonb_object_agg(code, member), '{}'::jsonb)
    FROM jsonb_each(in_members) AS members(code, member)
    JOIN a_type_map t ON t.id = coalesce(member ->> 'reference_type', member ->> 'type')
    WHERE in_site = ANY(t.sites) OR ((member ->> 'reference_type') IS NULL AND a_pg_type_id_to_json(member ->> 'type')::integer < 0)
$$;

CREATE OR REPLACE FUNCTION a_characteristic_scope_at_site(in_binding jsonb, in_site uuid) RETURNS jsonb
LANGUAGE sql STABLE AS $$
    SELECT in_binding -> 'applicability'
    WHERE a_characteristic_type_at_site(in_binding ->> 'object_type', in_site)
      AND a_characteristic_type_at_site(in_binding ->> 'plan_type', in_site)
      AND a_characteristic_type_at_site(in_binding ->> 'register_type', in_site)
      AND a_characteristic_type_at_site(in_binding #>> '{applicability,kind_type}', in_site)
      AND a_characteristic_type_at_site(in_binding #>> '{applicability,membership_type}', in_site)
      AND NOT EXISTS (
          SELECT FROM jsonb_array_elements(in_binding #> '{applicability,matches}') AS match(field)
          WHERE NOT a_characteristic_type_at_site(field ->> 'value_type', in_site)
      )
$$;

CREATE OR REPLACE FUNCTION a_characteristic_reference_visible(in_type text, in_table text, in_key text, in_ref uuid) RETURNS boolean
LANGUAGE plpgsql STABLE AS $$
DECLARE
    matched integer;
BEGIN
    IF in_type IS NULL OR in_ref IS NULL OR right(in_ref::text, 4) <> right(in_type, 4) THEN
        RETURN false;
    END IF;
    SELECT q.row_count INTO matched FROM a_execute_rls_list_query(format(
        'SELECT count(*)::integer, NULL::jsonb FROM %I.%I WHERE %I = $1',
        current_schema(), in_table, in_key), in_ref, current_schema()) q;
    RETURN matched = 1;
END;
$$;

CREATE OR REPLACE FUNCTION a_characteristic_kind_visible(in_scope jsonb, in_kind uuid) RETURNS boolean
LANGUAGE sql STABLE AS $$
    SELECT a_characteristic_reference_visible(in_scope ->> 'kind_type', in_scope ->> 'kind_table', in_scope ->> 'kind_key', in_kind)
$$;

-- Use the same membership test for RLS reads and writes and for the complete stored-fact check.
-- The SQL expressions are fixed by internal callers; identifiers and values from the binding are quoted here.
CREATE OR REPLACE FUNCTION a_characteristic_membership_predicate(in_scope jsonb,
    in_kind_sql text, in_property_sql text, in_object_values_sql text) RETURNS text
LANGUAGE plpgsql STABLE AS $$
DECLARE
    field jsonb;
    condition text := '';
BEGIN
    FOR field IN SELECT m FROM jsonb_array_elements(in_scope -> 'matches') m LOOP
        condition := condition || format($condition$
            AND ((m.%1$I = ((%2$s) ->> %3$L)::uuid AND m.%1$I <> %4$L::uuid
                AND EXISTS (SELECT FROM %5$I.%6$I v WHERE v.%7$I = m.%1$I))%8$s)
        $condition$, field ->> 'membership_field', in_object_values_sql, field ->> 'object_field', field ->> 'empty_ref',
            current_schema(), field ->> 'value_table', field ->> 'value_key',
            CASE WHEN (field ->> 'empty_matches_all')::boolean THEN
                format(' OR m.%I IS NULL OR m.%I = %L::uuid',
                    field ->> 'membership_field', field ->> 'membership_field', field ->> 'empty_ref')
                ELSE '' END);
    END LOOP;
    RETURN format($predicate$
        EXISTS (
            SELECT FROM %1$I.%2$I m JOIN %1$I.%3$I k ON k.%4$I = m.%5$I
            WHERE m.%5$I = (%6$s) AND m.%7$I = (%8$s)%9$s
        )
    $predicate$, current_schema(), in_scope ->> 'membership_table', in_scope ->> 'kind_table', in_scope ->> 'kind_key',
        in_scope ->> 'membership_kind', in_kind_sql, in_scope ->> 'membership_property', in_property_sql, condition);
END;
$$;

CREATE OR REPLACE FUNCTION a_characteristic_form_filter_values(in_scope jsonb, in_filters jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE AS $$
DECLARE
    filter record;
    field jsonb;
    value_ref uuid;
    object_values jsonb := '{}'::jsonb;
BEGIN
    FOR filter IN SELECT key, value FROM jsonb_each(in_filters) LOOP
        SELECT m INTO field FROM jsonb_array_elements(in_scope -> 'matches') m
        WHERE m ->> 'object_field_id' = filter.key;
        IF field IS NULL OR jsonb_typeof(filter.value) NOT IN ('null','string') OR
           (jsonb_typeof(filter.value) = 'string' AND filter.value #>> '{}' !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$') THEN
            PERFORM a_raise_error('Invalid object characteristics filters');
        END IF;
        value_ref := (filter.value #>> '{}')::uuid;
        IF value_ref IS NULL OR value_ref = (field ->> 'empty_ref')::uuid THEN CONTINUE; END IF;
        IF NOT a_characteristic_reference_visible(field ->> 'value_type', field ->> 'value_table', field ->> 'value_key', value_ref) THEN
            PERFORM a_raise_error('Characteristic filter value is unavailable');
        END IF;
        object_values := object_values || jsonb_build_object(field ->> 'object_field', value_ref);
    END LOOP;
    RETURN object_values;
END;
$$;

CREATE OR REPLACE FUNCTION a_characteristic_definitions(in_binding jsonb, in_site uuid, in_kind uuid,
    in_object_values jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE AS $$
DECLARE
    admitted_types jsonb;
    definitions jsonb;
    scope jsonb;
    membership_condition text := '';
BEGIN
    IF in_binding IS NULL OR NOT a_characteristic_type_at_site(in_binding ->> 'plan_type', in_site)
        OR NOT a_characteristic_type_at_site(in_binding ->> 'register_type', in_site) THEN
        RETURN '[]'::jsonb;
    END IF;
    admitted_types := a_characteristic_members_at_site(in_binding -> 'members', in_site);
    IF in_kind IS NOT NULL THEN
        scope := a_characteristic_scope_at_site(in_binding, in_site);
        IF scope IS NULL THEN RETURN '[]'::jsonb; END IF;
        membership_condition := ' AND ' || a_characteristic_membership_predicate(
            scope, '$1', format('p.%I', in_binding ->> 'plan_key'), '$2');
    END IF;

    SELECT q.rows INTO definitions FROM a_execute_rls_list_query(format($query$
        SELECT count(*)::integer, coalesce(jsonb_agg(jsonb_build_object(
            'binding', %s, 'reference', p.%I, 'title', p.%I, 'type_id', p.%I, 'plan', %L
        ) ORDER BY p.%I, p.%I), '[]'::jsonb)
        FROM %I.%I p WHERE %L::jsonb ? p.%I::text%s
    $query$, (in_binding ->> 'id')::integer, in_binding ->> 'plan_key', in_binding ->> 'plan_title',
        in_binding ->> 'plan_type_field', in_binding ->> 'plan_type', in_binding ->> 'plan_title',
        in_binding ->> 'plan_key', current_schema(), in_binding ->> 'plan_table', admitted_types,
        in_binding ->> 'plan_type_field', membership_condition), in_kind, current_schema(), in_object_values) q;
    RETURN definitions;
END;
$$;

CREATE OR REPLACE FUNCTION a_characteristic_definitions(in_binding jsonb, in_site uuid, in_kind uuid) RETURNS jsonb
LANGUAGE sql STABLE AS $$ SELECT a_characteristic_definitions(in_binding, in_site, in_kind, '{}'::jsonb) $$;

CREATE OR REPLACE FUNCTION a_characteristic_definitions(in_binding jsonb, in_site uuid) RETURNS jsonb
LANGUAGE sql STABLE AS $$ SELECT a_characteristic_definitions(in_binding, in_site, NULL::uuid) $$;

CREATE OR REPLACE FUNCTION a_characteristic_form_binding(in_type text, in_site uuid) RETURNS jsonb
LANGUAGE sql STABLE AS $$
    SELECT b FROM a_characteristic_binding('object', in_type) b
    WHERE a_characteristic_type_at_site(in_type, in_site)
      AND a_characteristic_type_at_site(b ->> 'plan_type', in_site)
      AND a_characteristic_type_at_site(b ->> 'register_type', in_site)
      AND (NOT b ? 'applicability' OR a_characteristic_scope_at_site(b, in_site) IS NOT NULL)
$$;

CREATE OR REPLACE FUNCTION a_characteristic_require_visible_object(in_binding jsonb, in_ref uuid) RETURNS void
LANGUAGE plpgsql STABLE AS $$
DECLARE
    object_table text;
    visible integer;
BEGIN
    SELECT type_name INTO STRICT object_table FROM a_type_map WHERE id = in_binding ->> 'object_type';
    SELECT q.row_count INTO visible FROM a_execute_rls_list_query(format(
        'SELECT count(*)::integer, NULL::jsonb FROM %I.%I WHERE %I = $1', current_schema(),
        object_table, a_www_field_name(in_binding ->> 'object_type', '-1')), in_ref, current_schema()) q;
    IF visible <> 1 THEN PERFORM a_raise_error('Characteristic object is unavailable'); END IF;
END;
$$;

-- A single RLS read supplies both values and the canonical states used by the register editor.
CREATE OR REPLACE FUNCTION a_characteristic_form_rows(in_binding jsonb, in_ref uuid, in_properties jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE AS $$
DECLARE
    rows_by_property jsonb;
BEGIN
    IF in_ref IS NULL OR jsonb_array_length(in_properties) = 0 THEN RETURN '{}'::jsonb; END IF;
    SELECT q.rows INTO rows_by_property FROM a_execute_rls_list_query(format($query$
        SELECT count(*)::integer, coalesce(jsonb_object_agg(r.%1$I, %2$s), '{}'::jsonb)
        FROM %3$I.%4$I r WHERE r.%5$I = $1 AND r.%1$I IN
            (SELECT property::uuid FROM jsonb_array_elements_text($2) p(property))
    $query$, in_binding ->> 'register_property', a_conf_full_json_expr(in_binding ->> 'register_type', 'r', false),
        current_schema(), in_binding ->> 'register_table', in_binding ->> 'register_object'),
        in_ref, current_schema(), in_properties) q;
    RETURN rows_by_property;
END;
$$;

CREATE OR REPLACE FUNCTION a_characteristic_form_token(in_row jsonb) RETURNS text
LANGUAGE sql IMMUTABLE STRICT AS $$ SELECT encode(sha256(convert_to(in_row::text, 'UTF8')), 'hex') $$;

CREATE OR REPLACE PROCEDURE a_call_www_characteristics(IN ctx a_ctx, INOUT result a_result, IN request jsonb, INOUT response jsonb)
LANGUAGE plpgsql AS $$
DECLARE
    type_ref uuid;
    type_id text;
    object_ref uuid;
    kind uuid;
    binding jsonb;
    scope jsonb;
    object_values jsonb;
    definitions jsonb;
    properties jsonb;
    stored jsonb;
    value_field text;
    fields jsonb;
    presentations jsonb := '[]'::jsonb;
    ref_group record;
    visible_refs jsonb;
BEGIN
    IF jsonb_typeof(request) IS DISTINCT FROM 'object' OR NOT request ?& ARRAY['1','2','3']
       OR request - ARRAY['1','2','3','5'] <> '{}'::jsonb OR jsonb_typeof(request -> '1') <> 'string'
       OR jsonb_typeof(request -> '2') NOT IN ('string','null') OR jsonb_typeof(request -> '3') NOT IN ('string','null')
       OR (request ? '5' AND jsonb_typeof(request -> '5') <> 'object') THEN
        PERFORM a_raise_error('Invalid object characteristics request');
    END IF;
    type_ref := (request ->> '1')::uuid;
    type_id := a_www_persistent_type_id(type_ref);
    IF replace(type_ref::text, '-', '') <> repeat('0', 28) || right(type_id, 4)
       OR NOT EXISTS (SELECT 1 FROM a_type_map t WHERE t.id = type_id AND t.typ IN ('md_catalog', 'md_document')) THEN
        PERFORM a_raise_error('Object characteristics require a catalog or document type');
    END IF;
    CALL a_www_require_type_site(ctx, result, type_id);
    IF result.failed THEN RETURN; END IF;
    binding := a_characteristic_form_binding(type_id, ctx.site);
    IF binding IS NULL THEN
        response := jsonb_build_object('1', '[]'::jsonb, '2', NULL, '3', NULL, '4', '[]'::jsonb);
        RETURN;
    END IF;
    scope := binding -> 'applicability';
    object_ref := (request ->> '2')::uuid;
    IF object_ref IS NOT NULL THEN PERFORM a_characteristic_require_visible_object(binding, object_ref); END IF;
    kind := (request ->> '3')::uuid;
    IF kind IS NOT NULL AND NOT a_characteristic_kind_visible(scope, kind) THEN
        PERFORM a_raise_error('Characteristic kind is unavailable');
    END IF;
    object_values := a_characteristic_form_filter_values(scope, request -> '5');
    definitions := CASE WHEN scope IS NOT NULL AND kind IS NULL THEN '[]'::jsonb
        ELSE a_characteristic_definitions(binding, ctx.site, kind, object_values) END;
    SELECT coalesce(jsonb_agg(d -> 'reference'), '[]'::jsonb) INTO properties FROM jsonb_array_elements(definitions) d;
    stored := a_characteristic_form_rows(binding, object_ref, properties);
    SELECT f.field_id INTO STRICT value_field FROM a_type_field_map f
    WHERE f.owner_id = binding ->> 'register_type' AND f.field_name = binding ->> 'register_value';
    SELECT coalesce(jsonb_agg(jsonb_build_object('1', d -> 'reference', '2', d -> 'title',
           '3', a_pg_type_id_to_json(d ->> 'type_id'), '4', stored -> (d ->> 'reference') -> value_field,
           '5', (binding #> ARRAY['members', d ->> 'type_id']) ? 'choice_owner',
           '6', a_characteristic_form_token(stored -> (d ->> 'reference'))) ORDER BY n), '[]'::jsonb)
        INTO fields FROM jsonb_array_elements(definitions) WITH ORDINALITY AS definition(d,n);
    -- Resolve captions only for visible choices, in one visibility query per reference type.
    FOR ref_group IN
        SELECT a_www_persistent_type_id((f #>> '{4,1}')::uuid) AS ref_type,
               jsonb_agg(DISTINCT f #> '{4,1}') AS refs
        FROM jsonb_array_elements(fields) f WHERE f #> '{4,0}' = '0'::jsonb GROUP BY 1
    LOOP
        SELECT q.rows INTO visible_refs FROM a_execute_rls_list_query(format(
            'SELECT count(*)::integer, coalesce(jsonb_agg(%1$I), ''[]''::jsonb) FROM %2$I.%3$I
             WHERE %1$I IN (SELECT ref::uuid FROM jsonb_array_elements_text($2) t(ref))',
            a_www_field_name(ref_group.ref_type, '-1'), current_schema(),
            (SELECT type_name FROM a_type_map WHERE id = ref_group.ref_type)), NULL, current_schema(), ref_group.refs) q;
        SELECT presentations || coalesce(jsonb_agg(a_www_ref_data(ref::uuid) ORDER BY ref), '[]'::jsonb)
            INTO presentations FROM jsonb_array_elements_text(visible_refs) t(ref);
    END LOOP;
    response := jsonb_build_object('1', fields, '2', binding -> 'plan_type',
        '3', (scope ->> 'object_kind_id')::integer, '4', presentations);
    IF jsonb_array_length(scope -> 'matches') > 0 THEN
        response := response || jsonb_build_object('5', (SELECT jsonb_agg((m ->> 'object_field_id')::integer ORDER BY n)
            FROM jsonb_array_elements(scope -> 'matches') WITH ORDINALITY AS match(m,n)));
    END IF;
END;
$$;

CREATE OR REPLACE PROCEDURE a_validate_characteristic_definition(IN in_type text, IN in_ref uuid,
    IN in_candidate regclass, IN in_previous jsonb, IN in_fields jsonb DEFAULT NULL)
LANGUAGE plpgsql AS $$
DECLARE
    bindings jsonb := a_characteristic_bindings('definition', in_type);
    binding jsonb;
    reg record;
    candidate_type text;
    previous_type text;
    assignments boolean;
BEGIN
    IF jsonb_array_length(bindings) = 0 THEN RETURN; END IF;
    binding := bindings -> 0;
    IF EXISTS (SELECT FROM a_type_field_map WHERE owner_id = in_type AND field_id = '-7') THEN
        IF in_candidate IS NULL THEN assignments:=(in_fields->>'is_group$')::boolean;
        ELSE EXECUTE format('SELECT "is_group$" FROM %s', in_candidate) INTO assignments;
        END IF;
        IF assignments THEN RETURN; END IF;
    END IF;
    IF in_candidate IS NULL THEN candidate_type:=in_fields->>(binding->>'plan_type_field');
    ELSE EXECUTE format('SELECT %I::text FROM %s', binding ->> 'plan_type_field', in_candidate) INTO STRICT candidate_type;
    END IF;
    IF candidate_type IS NULL OR NOT (binding -> 'members' ? candidate_type) THEN
        RAISE EXCEPTION 'Characteristic value type is not a member of the plan';
    END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended(current_schema() || ':' || in_ref::text, 0));
    previous_type := in_previous ->> (binding ->> 'plan_type_field');
    IF previous_type IS DISTINCT FROM candidate_type THEN
        FOR reg IN
            SELECT DISTINCT b ->> 'register_table' AS register_table, b ->> 'register_property' AS register_property
            FROM jsonb_array_elements(bindings) b
            ORDER BY 1, 2
        LOOP
            EXECUTE format('SELECT EXISTS (SELECT 1 FROM %I.%I WHERE %I = $1)',
                current_schema(), reg.register_table, reg.register_property) INTO assignments USING in_ref;
            IF assignments THEN RAISE EXCEPTION 'Cannot change a characteristic type while assignments exist'; END IF;
        END LOOP;
    END IF;
END;
$$;

-- Check raw numeric inputs before casting into candidate_rel so values with more
-- fractional digits than the base numeric branch (for example 12.34001 -> numeric(10,4)
-- -> 12.3400) cannot silently lose precision before narrowed-variant validation.
CREATE OR REPLACE PROCEDURE a_validate_characteristic_raw_rows(IN in_type text, IN in_site uuid, IN in_rows jsonb)
LANGUAGE plpgsql AS $$
DECLARE
    bindings jsonb := a_characteristic_bindings('register', in_type);
    value_field_id text;
    value_union_type_id text;
    base_scale integer;
    raw_row jsonb;
    raw_val jsonb;
    raw_num numeric;
BEGIN
    IF jsonb_array_length(bindings) = 0 OR in_rows IS NULL OR jsonb_typeof(in_rows) <> 'array' THEN RETURN; END IF;
    SELECT field_id, field_type_id
      INTO value_field_id, value_union_type_id
      FROM a_type_field_map
     WHERE owner_id = in_type AND field_name = bindings -> 0 ->> 'register_value';
    IF value_field_id IS NULL OR value_union_type_id IS NULL THEN RETURN; END IF;
    SELECT CASE
        WHEN (CASE WHEN pt.typtype = 'd' THEN pt.typbasetype ELSE pt.oid END) = 'numeric'::regtype
             AND (CASE WHEN pt.typtype = 'd' THEN pt.typtypmod ELSE a.atttypmod END) > 0
        THEN ((CASE WHEN pt.typtype = 'd' THEN pt.typtypmod ELSE a.atttypmod END) - 4) & 65535
        ELSE NULL
    END
      INTO base_scale
      FROM a_type_map ut
      JOIN pg_attribute a ON a.attrelid = ut.class_oid AND a.attname = 'n' AND NOT a.attisdropped
      JOIN pg_type pt ON pt.oid = a.atttypid
     WHERE ut.id = value_union_type_id;
    IF base_scale IS NULL THEN RETURN; END IF;
    FOR raw_row IN SELECT value FROM jsonb_array_elements(in_rows) LOOP
        IF jsonb_typeof(raw_row) <> 'object' THEN CONTINUE; END IF;
        raw_val := raw_row -> value_field_id;
        IF jsonb_typeof(raw_val) = 'array' AND jsonb_array_length(raw_val) = 2
           AND jsonb_typeof(raw_val -> 0) IN ('number', 'string')
           AND a_jsonb_scalar_to_text(raw_val -> 0) = '2'
           AND jsonb_typeof(raw_val -> 1) IN ('number', 'string') THEN
            raw_num := a_jsonb_scalar_to_text(raw_val -> 1)::numeric;
            IF scale(trim_scale(raw_num)) > base_scale THEN
                RAISE EXCEPTION 'Number exceeds allowed fractional digits for characteristic value';
            END IF;
        END IF;
    END LOOP;
END;
$$;

-- Loading an independent set stores any branch of its declared union. An
-- absent definition or a changed ValueType does not constrain stored facts.
-- Preserve site and row access to existing references, including the actual
-- reference branch when it differs from the current definition.
CREATE OR REPLACE PROCEDURE a_check_loaded_characteristic_access(IN in_type text, IN in_site uuid, IN in_candidate anyarray)
LANGUAGE plpgsql AS $$
DECLARE
    binding jsonb := a_characteristic_bindings('register', in_type) -> 0;
    ref uuid;
    target text;
    relation text;
    key_field text;
    denied boolean;
BEGIN
    IF binding IS NULL THEN RETURN; END IF;
    FOR ref IN EXECUTE format($refs$
        SELECT DISTINCT r FROM %s c CROSS JOIN LATERAL (VALUES
            (c.%I::uuid), (c.%I::uuid), ((to_jsonb(c.%I) ->> 'r')::uuid)) v(r)
        WHERE r IS NOT NULL AND r > '00000000-0000-0000-0000-00000000ffff'::uuid
    $refs$, 'unnest($1)', binding ->> 'register_object', binding ->> 'register_property', binding ->> 'register_value') USING in_candidate
    LOOP
        target := a_www_persistent_type_id(ref);
        SELECT type_name INTO relation FROM a_type_map WHERE id = target AND in_site = ANY(sites);
        IF NOT FOUND THEN RAISE EXCEPTION 'Characteristic reference type is unavailable'; END IF;
        key_field := a_www_field_name(target, '-1');
        EXECUTE format('SELECT EXISTS (SELECT FROM %I.%I WHERE %I = $1)
                        AND NOT a_characteristic_reference_visible($2, $3, $4, $1)',
            current_schema(), relation, key_field) INTO denied USING ref, target, relation, key_field;
        IF denied THEN RAISE EXCEPTION 'Characteristic reference is unavailable'; END IF;
    END LOOP;
END;
$$;

CREATE OR REPLACE PROCEDURE a_validate_characteristic_assignments(IN in_type text, IN in_site uuid, IN in_candidate anyarray)
LANGUAGE plpgsql AS $$
DECLARE
    bindings jsonb := a_characteristic_bindings('register', in_type);
    first_binding jsonb;
    binding jsonb;
    definitions_by_owner jsonb := '{}'::jsonb;
    visible_definitions jsonb;
    definition jsonb;
    assignment jsonb;
    member jsonb;
    property uuid;
    object_ref uuid;
    object_type_id text;
    object_table text;
    applicability jsonb;
    applicability_condition text;
    value jsonb;
    reference_value uuid;
    accessible integer;
    owner_condition text;
    string_value text;
    string_length integer;
    length_limit integer;
    num_value numeric;
    num_precision integer;
    num_int_digits integer;
BEGIN
    IF jsonb_array_length(bindings) = 0 THEN RETURN; END IF;
    first_binding := bindings -> 0;
    FOR object_ref IN EXECUTE format('SELECT DISTINCT %I::uuid FROM %s ORDER BY 1',
        first_binding ->> 'register_object', 'unnest($1)') USING in_candidate
    LOOP
        IF object_ref IS NULL OR object_ref <= '00000000-0000-0000-0000-00000000ffff'::uuid THEN
            RAISE EXCEPTION 'Characteristic object is unavailable';
        END IF;
        object_type_id := a_www_persistent_type_id(object_ref);
        SELECT b INTO binding FROM jsonb_array_elements(bindings) AS item(b)
        WHERE b ->> 'object_type' = object_type_id LIMIT 1;
        IF binding IS NULL THEN
            RAISE EXCEPTION 'Characteristic object type is not bound to this register';
        END IF;
        IF NOT a_characteristic_type_at_site(binding ->> 'object_type', in_site) THEN
            RAISE EXCEPTION 'Characteristic object type is unavailable';
        END IF;
        IF binding ? 'applicability' THEN
            IF a_characteristic_scope_at_site(binding, in_site) IS NULL THEN
                RAISE EXCEPTION 'Characteristic applicability is unavailable';
            END IF;
            -- A standalone register writer and a concurrent owner scope change must agree on the final set.
            PERFORM pg_advisory_xact_lock(hashtextextended(current_schema() || ':characteristics:' || object_ref::text, 0));
        END IF;
    END LOOP;
    FOR property IN EXECUTE format('SELECT DISTINCT %I::uuid FROM %s ORDER BY 1', first_binding ->> 'register_property', 'unnest($1)') USING in_candidate
    LOOP
        PERFORM pg_advisory_xact_lock(hashtextextended(current_schema() || ':' || property::text, 0));
    END LOOP;
    FOR assignment IN EXECUTE format('SELECT to_jsonb(candidate) FROM %s AS candidate', 'unnest($1)') USING in_candidate
    LOOP
        property := (assignment ->> (first_binding ->> 'register_property'))::uuid;
        object_ref := (assignment ->> (first_binding ->> 'register_object'))::uuid;
        object_type_id := a_www_persistent_type_id(object_ref);
        SELECT b INTO STRICT binding FROM jsonb_array_elements(bindings) AS item(b)
        WHERE b ->> 'object_type' = object_type_id LIMIT 1;
        IF NOT (definitions_by_owner ? object_type_id) THEN
            definitions_by_owner := definitions_by_owner || jsonb_build_object(object_type_id,
                a_characteristic_definitions(binding, in_site));
        END IF;
        visible_definitions := definitions_by_owner -> object_type_id;
        SELECT item.value INTO definition FROM jsonb_array_elements(visible_definitions) AS item(value)
        WHERE item.value ->> 'reference' = property::text;
        IF NOT FOUND THEN RAISE EXCEPTION 'Characteristic definition is unavailable'; END IF;
        member := binding #> ARRAY['members', definition ->> 'type_id'];
        value := assignment -> (binding ->> 'register_value');
        IF value ->> (member ->> 'branch') IS NULL THEN
            RAISE EXCEPTION 'Value does not match the characteristic type';
        END IF;
        IF member ? 'string_domain' THEN
            string_value := value ->> 's';
            length_limit := (member ->> 'length')::integer;
            IF length_limit > 0 THEN
                -- md_string length counts UTF-16 code units, including two per supplementary character.
                string_length := char_length(string_value) + regexp_count(string_value COLLATE "C", U&'[\+010000-\+10FFFF]');
                IF string_length > length_limit OR ((member ->> 'fixed')::boolean AND string_length <> length_limit) THEN
                    RAISE EXCEPTION 'Invalid string length for characteristic "%"', definition ->> 'title';
                END IF;
            END IF;
            -- Apply the selected declaration's domain checks to the shared string branch.
            EXECUTE format('SELECT $1::%I.%I', current_schema(), member ->> 'string_domain') USING string_value;
        END IF;
        IF member ? 'number_domain' THEN
            num_value := (value ->> 'n')::numeric;
            num_precision := (member ->> 'precision')::integer;
            num_int_digits := (member ->> 'digit_count')::integer - num_precision;
            IF scale(trim_scale(num_value)) > num_precision THEN
                RAISE EXCEPTION 'Number exceeds allowed fractional digits for characteristic "%"', definition ->> 'title';
            END IF;
            IF (num_int_digits <= 0 AND trunc(abs(num_value)) <> 0)
               OR (num_int_digits > 0 AND trunc(abs(num_value)) >= power(10::numeric, num_int_digits)) THEN
                RAISE EXCEPTION 'Number exceeds allowed digit count for characteristic "%"', definition ->> 'title';
            END IF;
            IF (member ? 'min_value' AND num_value < (member ->> 'min_value')::numeric)
               OR (member ? 'max_value' AND num_value > (member ->> 'max_value')::numeric) THEN
                RAISE EXCEPTION 'Number is out of allowed range for characteristic "%"', definition ->> 'title';
            END IF;
            -- Apply the selected declaration's domain checks to the shared numeric branch without rounding.
            EXECUTE format('SELECT $1::%I.%I', current_schema(), member ->> 'number_domain') USING num_value;
        END IF;
        SELECT type_name INTO STRICT object_table FROM a_type_map WHERE id = object_type_id;
        applicability_condition := '';
        IF binding ? 'applicability' THEN
            applicability := a_characteristic_scope_at_site(binding, in_site);
            applicability_condition := ' AND ' || a_characteristic_membership_predicate(
                applicability, format('o.%I', applicability ->> 'object_kind'), '($2 ->> ''property'')::uuid', 'to_jsonb(o)');
        END IF;
        SELECT q.row_count INTO accessible FROM a_execute_rls_list_query(format(
            'SELECT count(*)::integer, NULL::jsonb FROM %I.%I o WHERE o.%I = $1%s',
            current_schema(), object_table, a_www_field_name(object_type_id, '-1'), applicability_condition),
            object_ref, current_schema(), jsonb_build_object('property', property)) q;
        IF accessible <> 1 THEN RAISE EXCEPTION 'Characteristic object or applicable property is unavailable'; END IF;

        IF member ->> 'branch' = 'r' THEN
            reference_value := (value ->> 'r')::uuid;
            owner_condition := CASE WHEN member ? 'choice_owner' THEN format(' AND %I = %L::uuid',
                member ->> 'choice_owner', property) ELSE '' END;
            SELECT q.row_count INTO accessible FROM a_execute_rls_list_query(format(
                'SELECT count(*)::integer, NULL::jsonb FROM %I.%I WHERE %I = $1%s', current_schema(),
                member ->> 'reference_table', a_www_field_name(member ->> 'reference_type', '-1'), owner_condition),
                reference_value, current_schema()) q;
            IF accessible <> 1 THEN RAISE EXCEPTION 'Characteristic reference value is unavailable for this property'; END IF;
        END IF;
    END LOOP;
END;
$$;

-- Called inside the controlled object write, after the physical object exists and before its OnWrite.
CREATE OR REPLACE PROCEDURE a_write_object_characteristics(IN ctx a_ctx, INOUT result a_result, IN binding jsonb,
    IN object_ref uuid, IN old_data jsonb, IN stored_data jsonb, IN changes jsonb)
LANGUAGE plpgsql AS $$
DECLARE
    scope jsonb := binding -> 'applicability';
    scope_changed boolean;
    properties jsonb;
    property_count integer;
    definitions jsonb;
    previous_rows jsonb;
    previous_row jsonb;
    change jsonb;
    property uuid;
    key jsonb;
    candidate jsonb;
    operation text;
    saved jsonb;
    field_ids jsonb;
    empty_row jsonb;
    incompatible boolean;
BEGIN
    scope_changed := old_data IS NOT NULL AND scope IS NOT NULL AND (
        stored_data ->> (scope ->> 'object_kind') IS DISTINCT FROM old_data ->> (scope ->> 'object_kind')
        OR EXISTS (
            SELECT FROM jsonb_array_elements(scope -> 'matches') m
            WHERE stored_data ->> (m ->> 'object_field') IS DISTINCT FROM old_data ->> (m ->> 'object_field')
        )
    );
    IF changes IS NULL AND NOT scope_changed THEN RETURN; END IF;
    IF scope IS NOT NULL THEN
        PERFORM pg_advisory_xact_lock(hashtextextended(current_schema() || ':characteristics:' || object_ref::text, 0));
    END IF;
    IF changes IS NOT NULL THEN
        IF binding IS NULL OR a_characteristic_form_binding(binding ->> 'object_type', ctx.site) IS NULL THEN
            PERFORM a_raise_error('Object characteristics are unavailable');
        END IF;
        IF jsonb_typeof(changes) IS DISTINCT FROM 'array' OR EXISTS (
            SELECT FROM jsonb_array_elements(changes) c WHERE jsonb_typeof(c) <> 'object'
                OR NOT c ?& ARRAY['1','2','3'] OR c - ARRAY['1','2','3'] <> '{}'::jsonb
                OR jsonb_typeof(c -> '1') <> 'string' OR jsonb_typeof(c -> '2') NOT IN ('array','null')
                OR jsonb_typeof(c -> '3') NOT IN ('string','null')
        ) THEN PERFORM a_raise_error('Invalid characteristic changes'); END IF;
        PERFORM a_characteristic_require_visible_object(binding, object_ref);
        SELECT coalesce(jsonb_agg((c ->> '1')::uuid), '[]'::jsonb), count(DISTINCT (c ->> '1')::uuid)
            INTO properties, property_count FROM jsonb_array_elements(changes) c;
        IF property_count <> jsonb_array_length(changes) THEN PERFORM a_raise_error('Duplicate characteristic change'); END IF;
        definitions := a_characteristic_definitions(binding, ctx.site);
        previous_rows := a_characteristic_form_rows(binding, object_ref, properties);
        SELECT jsonb_object_agg(field_name, field_id), jsonb_object_agg(field_id, NULL::text)
            INTO field_ids, empty_row FROM a_type_field_map WHERE owner_id = binding ->> 'register_type';
        FOR change IN SELECT c FROM jsonb_array_elements(changes) c ORDER BY (c ->> '1')::uuid LOOP
            property := (change ->> '1')::uuid;
            IF NOT EXISTS (SELECT FROM jsonb_array_elements(definitions) d WHERE d ->> 'reference' = property::text) THEN
                PERFORM a_raise_error('Characteristic definition is unavailable');
            END IF;
            previous_row := previous_rows -> property::text;
            IF a_characteristic_form_token(previous_row) IS DISTINCT FROM (change ->> '3') THEN
                PERFORM a_raise_error('A characteristic was changed by another session. Reload or cancel.');
            END IF;
            key := jsonb_build_object(field_ids ->> (binding ->> 'register_object'), object_ref,
                                      field_ids ->> (binding ->> 'register_property'), property);
            candidate := jsonb_build_object(field_ids ->> (binding ->> 'register_value'), change -> '2');
            IF change -> '2' = 'null'::jsonb THEN
                IF previous_row IS NULL THEN CONTINUE; END IF;
                operation := 'delete';
                candidate := NULL;
            ELSIF previous_row IS NULL THEN
                operation := 'create';
                candidate := empty_row || key || candidate;
            ELSE
                operation := 'update';
            END IF;
            CALL a_call_json_info_register_editor(ctx, result, binding ->> 'register_type', operation,
                key, to_jsonb(previous_row::text), candidate, saved);
            IF result.failed THEN RETURN; END IF;
            IF operation <> 'delete' AND saved -> 'key' IS DISTINCT FROM key THEN
                PERFORM a_raise_error('A register handler changed the object or property of the characteristic');
            END IF;
        END LOOP;
    END IF;
    IF scope_changed THEN
        -- Check all stored facts, including ones this editor cannot see. Do not disclose their identities.
        EXECUTE format('SELECT EXISTS (SELECT FROM %I.%I r WHERE r.%I = $1 AND NOT %s)',
            current_schema(), binding ->> 'register_table', binding ->> 'register_object',
            a_characteristic_membership_predicate(scope, format('($2 ->> %L)::uuid', scope ->> 'object_kind'),
                format('r.%I', binding ->> 'register_property'), '$2'))
            INTO incompatible USING object_ref, stored_data;
        IF incompatible THEN
            PERFORM a_raise_error('Some saved properties do not apply to the new selection. Restore the previous selection and clear those values before saving.');
        END IF;
    END IF;
END;
$$;

CREATE OR REPLACE FUNCTION a_characteristic_saved_changes(binding jsonb, object_ref uuid, changes jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE AS $$
DECLARE
    properties jsonb;
    rows_by_property jsonb;
    value_field text;
BEGIN
    SELECT coalesce(jsonb_agg((c ->> '1')::uuid ORDER BY n), '[]'::jsonb) INTO properties
        FROM jsonb_array_elements(changes) WITH ORDINALITY AS item(c,n);
    rows_by_property := a_characteristic_form_rows(binding, object_ref, properties);
    SELECT field_id INTO STRICT value_field FROM a_type_field_map
        WHERE owner_id = binding ->> 'register_type' AND field_name = binding ->> 'register_value';
    RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('1', p, '2', rows_by_property -> p -> value_field,
        '3', a_characteristic_form_token(rows_by_property -> p)) ORDER BY n), '[]'::jsonb)
        FROM jsonb_array_elements_text(properties) WITH ORDINALITY AS item(p,n));
END;
$$;

REVOKE ALL ON FUNCTION a_characteristic_type_at_site(text,uuid), a_characteristic_members_at_site(jsonb,uuid),
    a_characteristic_scope_at_site(jsonb,uuid), a_characteristic_kind_visible(jsonb,uuid),
    a_characteristic_reference_visible(text,text,text,uuid),
    a_characteristic_membership_predicate(jsonb,text,text,text), a_characteristic_form_filter_values(jsonb,jsonb),
    a_characteristic_definitions(jsonb,uuid), a_characteristic_definitions(jsonb,uuid,uuid),
    a_characteristic_definitions(jsonb,uuid,uuid,jsonb) FROM PUBLIC,r1_runtime;
REVOKE ALL ON PROCEDURE a_validate_characteristic_definition(text,uuid,regclass,jsonb,jsonb),
    a_validate_characteristic_raw_rows(text,uuid,jsonb),
    a_check_loaded_characteristic_access(text,uuid,anyarray),
    a_validate_characteristic_assignments(text,uuid,anyarray) FROM PUBLIC,r1_runtime;
REVOKE ALL ON FUNCTION a_characteristic_form_binding(text,uuid), a_characteristic_require_visible_object(jsonb,uuid),
    a_characteristic_form_rows(jsonb,uuid,jsonb), a_characteristic_form_token(jsonb),
    a_characteristic_saved_changes(jsonb,uuid,jsonb) FROM PUBLIC,r1_runtime;
REVOKE ALL ON PROCEDURE a_call_www_characteristics(a_ctx,a_result,jsonb,jsonb),
    a_write_object_characteristics(a_ctx,a_result,jsonb,uuid,jsonb,jsonb,jsonb) FROM PUBLIC,r1_runtime;
