-- Execute only the final, already validated register SELECT as r1_runtime. The
-- caller builds schema-qualified SQL and decodes the typed array; this helper
-- cannot inspect platform metadata and therefore cannot use its elevated
-- identity for anything except the RLS-controlled source read.
DROP FUNCTION IF EXISTS a_execute_rls_register_array_query(text, text, text[]) CASCADE;
CREATE FUNCTION a_execute_rls_register_array_query(
    in_sql text,
    in_schema text,
    in_params text[]
) RETURNS text AS
$$
DECLARE
    out_data text;
BEGIN
    IF in_schema !~ '^[a-z][a-z0-9_]*$' THEN
        RAISE EXCEPTION 'Invalid register query schema: %', in_schema;
    END IF;
    IF coalesce(cardinality(in_params), 0) > 5 THEN
        RAISE EXCEPTION 'Register query accepts at most five scalar parameters';
    END IF;
    PERFORM pg_catalog.set_config(
        'search_path',
        pg_catalog.format('%I, pg_temp', in_schema),
        true
    );
    EXECUTE in_sql INTO out_data
        USING in_params[1], in_params[2], in_params[3], in_params[4], in_params[5];
    RETURN out_data;
END;
$$ LANGUAGE plpgsql
   SECURITY DEFINER
   SET search_path = pg_catalog, pg_temp;

-- PostgreSQL requires the new owner to have CREATE during ownership transfer.
-- Installation runs in one transaction; runtime must retain only schema USAGE.
DO $grant$ BEGIN EXECUTE format('GRANT CREATE ON SCHEMA %I TO r1_runtime', current_schema()); END; $grant$;
ALTER FUNCTION a_execute_rls_register_array_query(text, text, text[]) OWNER TO r1_runtime;
DO $grant$ BEGIN EXECUTE format('REVOKE CREATE ON SCHEMA %I FROM r1_runtime', current_schema()); END; $grant$;
REVOKE ALL ON FUNCTION a_execute_rls_register_array_query(text, text, text[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION a_execute_rls_register_array_query(text, text, text[]) TO CURRENT_USER;

-- The relational register plans use the same JSONB bind slot as Dynamic View.
-- $1 remains reserved for the ordinary list target reference, and $2 carries
-- only validated values; SQL text is composed before entering r1_runtime.
DROP FUNCTION IF EXISTS a_execute_rls_register_array_query(text, text, jsonb) CASCADE;
CREATE FUNCTION a_execute_rls_register_array_query(
    in_sql text,
    in_schema text,
    in_params jsonb
) RETURNS text AS
$$
DECLARE
    out_data text;
BEGIN
    IF in_schema !~ '^[a-z][a-z0-9_]*$' OR jsonb_typeof(in_params) IS DISTINCT FROM 'object' THEN
        RAISE EXCEPTION 'Invalid bound register query context';
    END IF;
    PERFORM pg_catalog.set_config('search_path', pg_catalog.format('%I, pg_temp', in_schema), true);
    EXECUTE in_sql INTO out_data USING NULL::uuid, in_params;
    RETURN out_data;
END;
$$ LANGUAGE plpgsql
   SECURITY DEFINER
   SET search_path = pg_catalog, pg_temp;
DO $grant$ BEGIN EXECUTE format('GRANT CREATE ON SCHEMA %I TO r1_runtime', current_schema()); END; $grant$;
ALTER FUNCTION a_execute_rls_register_array_query(text, text, jsonb) OWNER TO r1_runtime;
DO $grant$ BEGIN EXECUTE format('REVOKE CREATE ON SCHEMA %I FROM r1_runtime', current_schema()); END; $grant$;
REVOKE ALL ON FUNCTION a_execute_rls_register_array_query(text, text, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION a_execute_rls_register_array_query(text, text, jsonb) TO CURRENT_USER;

-- Build one temporal-axis predicate for trusted register plans. Identifiers
-- come from the published field map, while boundary values remain SQL binds.
-- A document boundary compares the period and typed recorder together, so all
-- rows of that recorder at the period cross the boundary as a unit.
DROP FUNCTION IF EXISTS a_register_boundary_predicate(text, text, text, text, integer, integer, boolean, boolean, boolean) CASCADE;
CREATE FUNCTION a_register_boundary_predicate(
    in_period_field text,
    in_period_type text,
    in_recorder_field text,
    in_recorder_type text,
    in_period_slot integer,
    in_recorder_slot integer,
    in_document_position boolean,
    in_lower_boundary boolean,
    in_inclusive boolean
) RETURNS text AS
$$
DECLARE
    comparison_operator text;
BEGIN
    IF coalesce(in_period_field, '') = '' OR coalesce(in_period_type, '') = ''
       OR in_period_slot IS NULL OR in_period_slot NOT BETWEEN 1 AND 5
       OR in_document_position IS NULL OR in_lower_boundary IS NULL OR in_inclusive IS NULL
    THEN
        RAISE EXCEPTION 'Incomplete register boundary plan';
    END IF;
    comparison_operator := CASE
        WHEN in_lower_boundary AND in_inclusive THEN '>='
        WHEN in_lower_boundary THEN '>'
        WHEN in_inclusive THEN '<='
        ELSE '<'
    END;
    IF in_document_position THEN
        IF coalesce(in_recorder_field, '') = '' OR coalesce(in_recorder_type, '') = ''
           OR in_recorder_slot IS NULL OR in_recorder_slot NOT BETWEEN 1 AND 5
           OR in_recorder_slot = in_period_slot
        THEN
            RAISE EXCEPTION 'Incomplete register document-position plan';
        END IF;
        RETURN format(
            '(source.%1$I, source.%2$I) %3$s ($%4$s::%6$I.%7$I, $%5$s::%6$I.%8$I)',
            in_period_field, in_recorder_field, comparison_operator,
            in_period_slot, in_recorder_slot, current_schema(), in_period_type, in_recorder_type
        );
    END IF;
    RETURN format(
        'source.%1$I %2$s $%3$s::%4$I.%5$I',
        in_period_field, comparison_operator, in_period_slot,
        current_schema(), in_period_type
    );
END;
$$ LANGUAGE plpgsql STABLE;
REVOKE ALL ON FUNCTION a_register_boundary_predicate(text, text, text, text, integer, integer, boolean, boolean, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION a_register_boundary_predicate(text, text, text, text, integer, integer, boolean, boolean, boolean) TO CURRENT_USER;

-- Decode one public time, document position, or explicit boundary value using
-- the published ID-mode composite contract. A missing query parameter is a
-- caller error; only the Boolean field inside a supplied boundary has a
-- published false default. The concrete register recorder domain is checked
-- after the broad physical reference-family composite is reconstructed.
CREATE OR REPLACE FUNCTION a_independent_slice_boundary_period(in_period timestamp, in_recorder uuid)
RETURNS timestamp LANGUAGE plpgsql IMMUTABLE AS $$
BEGIN
    IF in_recorder IS NOT NULL THEN RAISE EXCEPTION 'Independent register boundaries have no recorder'; END IF;
    RETURN in_period;
END;
$$;

DROP FUNCTION IF EXISTS a_register_decode_query_boundary(text, text, text, jsonb) CASCADE;
CREATE FUNCTION a_register_decode_query_boundary(
    in_register_type_id text,
    in_operation text,
    in_kind text,
    in_value jsonb,
    OUT out_period timestamp without time zone,
    OUT out_recorder uuid,
    OUT out_inclusive boolean
) AS
$$
DECLARE
    register_type record;
    boundary_type record;
    period_field record;
    padj_field record;
    recorder_field record;
    inclusive_field record;
    registered_recorder record;
    allowed_ids text[];
    unknown_id text;
    value_sql text;
    raw_period text;
    padj_val integer;
    padj_len integer;
BEGIN
    SELECT * INTO register_type FROM a_type_map
    WHERE id = in_register_type_id AND t_typ = 't'
      AND (typ IN ('md_info_register', 'md_accumulation_register', 'md_turnover_register', 'md_accounting_register') OR
           typ = 'md_independent_info_register' AND register_periodicity IS NOT NULL AND left(id, 1) = '1');
    IF NOT FOUND THEN RAISE EXCEPTION 'Register boundary has no published register source'; END IF;
    IF in_operation NOT IN ('balance', 'slice', 'turnovers') OR in_operation IS NULL THEN
        RAISE EXCEPTION 'Unknown register boundary operation';
    END IF;
    IF in_kind NOT IN ('time', 'position', 'boundary', 'accounting_position', 'accounting_boundary') OR in_kind IS NULL THEN
        RAISE EXCEPTION 'Unknown register boundary value kind';
    END IF;
    IF in_kind IN ('accounting_position', 'accounting_boundary') AND register_type.typ <> 'md_accounting_register' THEN
        RAISE EXCEPTION 'Accounting boundary parameter is only valid for accounting registers';
    END IF;
    IF in_value IS NULL OR jsonb_typeof(in_value) = 'null' THEN
        RAISE EXCEPTION 'Register boundary parameter is required';
    END IF;
    SELECT * INTO registered_recorder FROM a_type_field_map
    WHERE owner_id = register_type.id AND field_name = 'recorder$';
    IF register_type.typ = 'md_independent_info_register' AND (in_operation <> 'slice' OR in_kind IN ('position', 'accounting_position')) THEN
        RAISE EXCEPTION 'Independent register slices accept only time boundaries';
    ELSIF register_type.typ <> 'md_independent_info_register' AND (NOT FOUND OR registered_recorder.field_type_t_typ NOT IN ('f', 'u')) THEN
        RAISE EXCEPTION 'Published register recorder type is unavailable';
    END IF;
    IF in_kind = 'time' THEN
        IF jsonb_typeof(in_value) <> 'string' THEN
            RAISE EXCEPTION 'Register time boundary must be a typed timestamp string';
        END IF;
        raw_period := in_value #>> '{}';
        IF raw_period ~ '\.[0-9]{3}[0-9]*[1-9][0-9]*' OR
           date_trunc('milliseconds', raw_period::timestamp) IS DISTINCT FROM raw_period::timestamp THEN
            RAISE EXCEPTION 'Register boundary period exceeds millisecond precision';
        END IF;
        SELECT * INTO period_field FROM a_type_field_map
        WHERE owner_id = register_type.id AND field_name = 'period$';
        IF NOT FOUND THEN RAISE EXCEPTION 'Published register period type is unavailable'; END IF;
        IF register_type.typ = 'md_independent_info_register' THEN
            out_period := raw_period::timestamp;
        ELSE
            value_sql := a_conf_json_value_sql('field', period_field.field_type_id, period_field.field_typ, in_value);
            EXECUTE format('SELECT (%s)::timestamp without time zone', value_sql) INTO out_period;
        END IF;
        out_recorder := NULL;
        out_inclusive := in_operation <> 'balance';
    ELSE
        SELECT * INTO boundary_type FROM a_type_map
        WHERE type_name = CASE in_kind
            WHEN 'position' THEN 'sys_register_document_position'
            WHEN 'boundary' THEN 'sys_register_boundary'
            WHEN 'accounting_position' THEN 'sys_accounting_position'
            ELSE 'sys_accounting_boundary'
          END
          AND t_typ = 'c' AND typ = 'md_memory_object';
        IF NOT FOUND THEN RAISE EXCEPTION 'Published register boundary composite is unavailable'; END IF;
        SELECT * INTO period_field FROM a_type_field_map
        WHERE owner_id = boundary_type.id AND field_name = 'period$';
        IF NOT FOUND THEN RAISE EXCEPTION 'Published boundary period field is unavailable'; END IF;
        SELECT * INTO padj_field FROM a_type_field_map
        WHERE owner_id = boundary_type.id AND field_name = 'period_adjustment$';
        SELECT * INTO recorder_field FROM a_type_field_map
        WHERE owner_id = boundary_type.id AND field_name = 'recorder$';
        IF NOT FOUND THEN RAISE EXCEPTION 'Published boundary recorder field is unavailable'; END IF;
        SELECT * INTO inclusive_field FROM a_type_field_map
        WHERE owner_id = boundary_type.id AND field_name = 'inclusive$';
        IF in_kind IN ('boundary', 'accounting_boundary') AND NOT FOUND THEN
            RAISE EXCEPTION 'Published boundary inclusion field is unavailable';
        END IF;
        IF jsonb_typeof(in_value) <> 'object' OR NOT in_value ? period_field.field_id
           OR jsonb_typeof(in_value -> period_field.field_id) = 'null' THEN
            RAISE EXCEPTION 'Register boundary period is required';
        END IF;
        IF in_kind IN ('position', 'accounting_position') AND (NOT in_value ? recorder_field.field_id
           OR jsonb_typeof(in_value -> recorder_field.field_id) = 'null') THEN
            RAISE EXCEPTION 'Register document position requires a recorder';
        END IF;
        allowed_ids := ARRAY[period_field.field_id, recorder_field.field_id];
        IF padj_field.field_id IS NOT NULL THEN allowed_ids := allowed_ids || padj_field.field_id; END IF;
        IF in_kind IN ('boundary', 'accounting_boundary') THEN allowed_ids := allowed_ids || inclusive_field.field_id; END IF;
        SELECT key INTO unknown_id FROM jsonb_object_keys(in_value) AS keys(key)
        WHERE key <> ALL(allowed_ids) LIMIT 1;
        IF unknown_id IS NOT NULL THEN
            RAISE EXCEPTION 'Unknown register boundary field id %', unknown_id;
        END IF;
        IF jsonb_typeof(in_value -> period_field.field_id) IS DISTINCT FROM 'string' THEN
            RAISE EXCEPTION 'Register boundary period must be a timestamp string';
        END IF;
        raw_period := in_value ->> period_field.field_id;
        IF raw_period ~ '\.[0-9]{3}[0-9]*[1-9][0-9]*' OR
           date_trunc('milliseconds', raw_period::timestamp) IS DISTINCT FROM raw_period::timestamp THEN
            RAISE EXCEPTION 'Register boundary period exceeds millisecond precision';
        END IF;
        IF padj_field.field_id IS NOT NULL AND in_value ? padj_field.field_id
           AND jsonb_typeof(in_value -> padj_field.field_id) <> 'null' THEN
            IF jsonb_typeof(in_value -> padj_field.field_id) IS DISTINCT FROM 'number'
               OR (in_value ->> padj_field.field_id) !~ '^-?[0-9]+$' THEN
                RAISE EXCEPTION 'Register boundary period_adjustment$ must be an integer';
            END IF;
        END IF;
        value_sql := a_conf_json_value_sql('record', boundary_type.id, NULL, in_value);
        IF in_kind IN ('boundary', 'accounting_boundary') THEN
            IF padj_field.field_id IS NOT NULL THEN
                EXECUTE format('SELECT ((%1$s).period$)::timestamp without time zone, '
                    '((%1$s).recorder$)::uuid, ((%1$s).inclusive$)::boolean, '
                    '((%1$s).period_adjustment$)::integer', value_sql)
                    INTO out_period, out_recorder, out_inclusive, padj_val;
            ELSE
                EXECUTE format('SELECT ((%1$s).period$)::timestamp without time zone, '
                    '((%1$s).recorder$)::uuid, ((%1$s).inclusive$)::boolean', value_sql)
                    INTO out_period, out_recorder, out_inclusive;
            END IF;
        ELSE
            IF padj_field.field_id IS NOT NULL THEN
                EXECUTE format('SELECT ((%1$s).period$)::timestamp without time zone, '
                    '((%1$s).recorder$)::uuid, ((%1$s).period_adjustment$)::integer', value_sql)
                    INTO out_period, out_recorder, padj_val;
            ELSE
                EXECUTE format('SELECT ((%1$s).period$)::timestamp without time zone, '
                    '((%1$s).recorder$)::uuid', value_sql)
                    INTO out_period, out_recorder;
            END IF;
            out_inclusive := in_operation <> 'balance';
        END IF;
        IF padj_val IS NOT NULL THEN
            SELECT b.period_adjustment_length INTO padj_len
              FROM a_accounting_register_binding b WHERE b.type_id = in_register_type_id;
            IF padj_val < 0 OR padj_val >= power(10, coalesce(padj_len, 0))::integer THEN
                RAISE EXCEPTION 'Register boundary period_adjustment$ % is out of range (0..%)',
                    padj_val, power(10, coalesce(padj_len, 0))::integer - 1;
            END IF;
        END IF;
    END IF;
    IF out_period IS NULL OR date_trunc('milliseconds', out_period) IS DISTINCT FROM out_period THEN
        RAISE EXCEPTION 'Register boundary period is absent or exceeds millisecond precision';
    END IF;
    IF out_recorder IS NOT NULL AND out_recorder <= '00000000-0000-0000-0000-00000000ffff'::uuid THEN
        IF in_kind IN ('position', 'accounting_position') THEN RAISE EXCEPTION 'Register document position requires a non-empty recorder'; END IF;
        out_recorder := NULL;
    END IF;
    IF out_recorder IS NOT NULL THEN
        IF register_type.typ = 'md_independent_info_register' THEN RAISE EXCEPTION 'Independent register boundaries have no recorder'; END IF;
        EXECUTE format('SELECT a_register_recorder_value($1, NULL::%I.%I, true)', current_schema(), registered_recorder.field_type_name)
            USING out_recorder;
    END IF;
END;
$$ LANGUAGE plpgsql;
REVOKE ALL ON FUNCTION a_register_decode_query_boundary(text, text, text, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION a_register_decode_query_boundary(text, text, text, jsonb) TO CURRENT_USER;

-- Typed historical slices for recorder-owned periodic information registers.
-- The caller provides an empty array of the concrete published main-table row
-- type; the procedure returns rows of that same PostgreSQL composite type.
-- Internal source filters contain checked field values or a typed membership list.
CREATE OR REPLACE FUNCTION a_register_filter_predicate(alias_name text, field_name name, type_id text, field_kind a_attr_typ, criterion jsonb)
RETURNS text LANGUAGE plpgsql STABLE AS $filter$
DECLARE sql_expr text; checked text; array_type_sql text; field_sql text := format('%I.%I',alias_name,field_name);
BEGIN
    IF jsonb_typeof(criterion)='object' AND criterion ? 'members' THEN
        IF jsonb_typeof(criterion->'members') IS DISTINCT FROM 'array' OR criterion - ARRAY['members','negated'] <> '{}'
           OR jsonb_typeof(criterion->'negated') IS DISTINCT FROM 'boolean' THEN RAISE EXCEPTION 'Invalid register membership filter'; END IF;
        IF jsonb_array_length(criterion->'members') = 0 THEN
            RETURN CASE WHEN (criterion->>'negated')::boolean THEN 'TRUE' ELSE 'FALSE' END;
        END IF;
        sql_expr:=a_conf_json_value_sql('field',type_id,'t',criterion->'members');
        EXECUTE 'SELECT ('||sql_expr||')::text' INTO checked;
        SELECT format_type(base.typarray, -1)
          INTO array_type_sql
          FROM a_type_map tm
          JOIN pg_type pt ON pt.oid = tm.type_oid
          JOIN pg_type base ON base.oid = CASE WHEN pt.typtype = 'd' THEN pt.typbasetype ELSE pt.oid END
         WHERE tm.id = type_id
           AND base.typarray <> 0;
        IF array_type_sql IS NOT NULL THEN
            RETURN format('%s(%s = ANY((SELECT %s)::%s))',CASE WHEN (criterion->>'negated')::boolean THEN 'NOT ' ELSE '' END,field_sql,sql_expr,array_type_sql);
        END IF;
        RETURN format('%s(%s = ANY(%s))',CASE WHEN (criterion->>'negated')::boolean THEN 'NOT ' ELSE '' END,field_sql,sql_expr);
    END IF;
    sql_expr:=a_conf_json_value_sql('field',type_id,field_kind,criterion);
    EXECUTE 'SELECT ('||sql_expr||')::text' INTO checked;
    RETURN format('%s IS NOT DISTINCT FROM %s',field_sql,sql_expr);
END $filter$;
REVOKE ALL ON FUNCTION a_register_filter_predicate(text,name,text,a_attr_typ,jsonb) FROM PUBLIC,r1_runtime;

DROP FUNCTION IF EXISTS a_register_slice_relational_plan(text, text, timestamp without time zone, uuid, bigint, boolean, jsonb, text) CASCADE;
CREATE FUNCTION a_register_slice_relational_plan(
    in_register_type_id text,
    in_direction text,
    in_at timestamp without time zone,
    in_at_recorder uuid,
    in_at_rn bigint,
    in_inclusive boolean,
    in_filter jsonb,
    in_bind_name text,
    OUT out_sql text,
    OUT out_bindings jsonb
) AS
$$
DECLARE
    register_type record;
    field record;
    period_field record;
    recorder_field record;
    row_number_field record;
    filter_entry record;
    dimensions_sql text[] := '{}';
    predicates_sql text[] := '{}';
    value_sql text;
    value_text text;
    filter_bindings jsonb := '{}'::jsonb;
    bind_root_sql text;
    period_bind_sql text;
    recorder_bind_sql text;
    rn_bind_sql text;
    filter_type_sql text;
    slice_table record;
    slice_columns text;
    dimensions_only boolean := true;
    direction_sql text;
    comparison_operator text;
BEGIN
    SELECT * INTO register_type FROM a_type_map
    WHERE id = in_register_type_id AND t_typ = 't'
      AND id ~ '^1[0-9a-f]{4}$' AND typ IN ('md_info_register','md_independent_info_register');
    IF NOT FOUND THEN RAISE EXCEPTION 'Relational slice expects a published information-register type'; END IF;
    IF coalesce(register_type.register_periodicity, 'nonperiodic') NOT IN (
        'second', 'day', 'month', 'quarter', 'year', 'recorder_position'
    ) THEN RAISE EXCEPTION 'Slice read requires a periodic information register'; END IF;
    IF in_direction NOT IN ('first', 'last') OR in_direction IS NULL THEN
        RAISE EXCEPTION 'Slice direction must be first or last';
    END IF;
    IF jsonb_typeof(in_filter) IS DISTINCT FROM 'object' THEN
        RAISE EXCEPTION 'Slice source filter must be a JSON object keyed by published field id';
    END IF;
    IF register_type.typ = 'md_independent_info_register' AND (in_at_recorder IS NOT NULL OR in_at_rn IS NOT NULL) THEN
        RAISE EXCEPTION 'Independent register boundaries have no recorder or row position';
    END IF;
    IF in_at IS NULL AND (in_at_recorder IS NOT NULL OR in_at_rn IS NOT NULL) THEN
        RAISE EXCEPTION 'Slice position requires a period';
    END IF;
    IF in_at IS NOT NULL AND in_inclusive IS NULL THEN
        RAISE EXCEPTION 'Historical slice requires an explicit inclusive boundary flag';
    END IF;
    IF in_at IS NOT NULL AND date_trunc('milliseconds', in_at) IS DISTINCT FROM in_at THEN
        RAISE EXCEPTION 'Slice boundary exceeds published millisecond precision';
    END IF;
    IF in_at_rn IS NOT NULL AND in_at_recorder IS NULL THEN
        RAISE EXCEPTION 'Exact row position requires a typed recorder';
    END IF;
    IF in_at_rn IS NOT NULL AND register_type.register_periodicity <> 'recorder_position' THEN
        RAISE EXCEPTION 'Exact row position is applicable only to recorder-position periodicity';
    END IF;
    IF in_bind_name IS NOT NULL AND in_bind_name !~ '^[a-z][a-z0-9_]{0,31}$' THEN
        RAISE EXCEPTION 'Invalid register plan binding name';
    END IF;
    SELECT * INTO period_field FROM a_type_field_map
    WHERE owner_id = register_type.id AND field_name = 'period$';
    IF NOT FOUND THEN RAISE EXCEPTION 'Periodic information register requires Period'; END IF;
    bind_root_sql := CASE WHEN in_bind_name IS NULL THEN '$2' ELSE format('($2 -> %L)', in_bind_name) END;
    period_bind_sql := format('(%s ->> ''at'')::timestamp', bind_root_sql);
    IF register_type.typ = 'md_info_register' THEN
        SELECT * INTO STRICT recorder_field FROM a_type_field_map
        WHERE owner_id = register_type.id AND field_name = 'recorder$' AND field_type_t_typ IN ('f', 'u');
        IF in_at_recorder IS NOT NULL THEN
            EXECUTE format('SELECT a_register_recorder_value($1, NULL::%I.%I, true)', current_schema(), recorder_field.field_type_name)
                USING in_at_recorder;
        END IF;
        SELECT * INTO STRICT row_number_field FROM a_type_field_map
        WHERE owner_id = register_type.id AND field_name = 'rn$';
        period_bind_sql := format('(%s ->> ''at'')::%I.%I', bind_root_sql, current_schema(), period_field.field_type_name);
        recorder_bind_sql := format('(%s ->> ''recorder'')::%I.%I', bind_root_sql, current_schema(), recorder_field.field_type_name);
        rn_bind_sql := format('(%s ->> ''rn'')::%I.%I', bind_root_sql, current_schema(), row_number_field.field_type_name);
        predicates_sql := predicates_sql || format('source.%I', 'active$');
    END IF;
    FOR field IN SELECT * FROM a_type_field_map
        WHERE owner_id = register_type.id AND field_typ = 'd' ORDER BY attnum
    LOOP dimensions_sql := dimensions_sql || format('source.%I', field.field_name); END LOOP;

    FOR filter_entry IN SELECT key, value FROM jsonb_each(in_filter) LOOP
        SELECT * INTO field FROM a_type_field_map
        WHERE owner_id = register_type.id AND field_id = filter_entry.key;
        IF NOT FOUND THEN
            RAISE EXCEPTION 'Slice source filter contains unknown field id %', filter_entry.key;
        END IF;
        dimensions_only := dimensions_only AND field.field_typ = 'd';
        IF jsonb_typeof(filter_entry.value)='object' AND filter_entry.value ? 'members' THEN
            predicates_sql := array_append(predicates_sql,a_register_filter_predicate('source',field.field_name,field.field_type_id,field.field_typ,filter_entry.value));
            CONTINUE;
        END IF;
        value_sql := a_conf_json_value_sql('field', field.field_type_id, field.field_typ, filter_entry.value);
        EXECUTE format('SELECT (%s)::text', value_sql) INTO value_text;
        filter_bindings := jsonb_set(filter_bindings, ARRAY[filter_entry.key],
            coalesce(to_jsonb(value_text), 'null'::jsonb));
        filter_type_sql := format('%I.%I%s', current_schema(), field.field_type_name,
            CASE WHEN field.field_typ = 't' THEN '[]' ELSE '' END);
        -- A present composite with all-null members is distinct from a SQL NULL datum.
        predicates_sql := predicates_sql || CASE WHEN value_text IS NULL AND field.field_type_t_typ IN ('s','c','r') THEN
            format('source.%I IS NOT DISTINCT FROM NULL', field.field_name)
        WHEN value_text IS NULL THEN
            format('source.%I IS NULL', field.field_name)
        ELSE format(
            'source.%1$I = ((%2$s -> ''filter'' ->> %3$L)::%4$s)',
            field.field_name, bind_root_sql, filter_entry.key, filter_type_sql
        ) END;
    END LOOP;
    direction_sql := CASE WHEN in_direction = 'last' THEN 'DESC' ELSE 'ASC' END;
    comparison_operator := CASE
        WHEN in_direction = 'last' AND in_inclusive THEN '<='
        WHEN in_direction = 'last' THEN '<'
        WHEN in_inclusive THEN '>='
        ELSE '>'
    END;
    IF in_at IS NOT NULL AND register_type.typ = 'md_independent_info_register' THEN
        predicates_sql := predicates_sql || format('source.%I %s %s', period_field.field_name, comparison_operator, period_bind_sql);
    ELSIF in_at IS NOT NULL THEN
        predicates_sql := predicates_sql || CASE
            WHEN in_at_rn IS NOT NULL THEN format(
                '(source.%1$I, source.%2$I, source.%3$I) %4$s (%5$s, %6$s, %7$s)',
                period_field.field_name, recorder_field.field_name, row_number_field.field_name,
                comparison_operator, period_bind_sql, recorder_bind_sql, rn_bind_sql
            )
            WHEN in_at_recorder IS NOT NULL THEN format(
                '(source.%1$I, source.%2$I) %3$s (%4$s, %5$s)',
                period_field.field_name, recorder_field.field_name,
                comparison_operator, period_bind_sql, recorder_bind_sql
            )
            ELSE format('source.%1$I %2$s %3$s',
                period_field.field_name, comparison_operator, period_bind_sql)
        END;
    END IF;
    IF register_type.typ = 'md_independent_info_register' THEN
        out_sql := format('SELECT %s source AS record_value, source."period$" AS sort_period, '
            'NULL::uuid AS sort_recorder, NULL::bigint AS sort_rn FROM %I.%I source WHERE %s '
            'ORDER BY %s source."period$" %s%s',
            CASE WHEN cardinality(dimensions_sql) > 0 THEN format('DISTINCT ON (%s)', array_to_string(dimensions_sql, ', ')) ELSE '' END,
            current_schema(), register_type.type_name, coalesce(nullif(array_to_string(predicates_sql, ' AND '), ''), 'true'),
            CASE WHEN cardinality(dimensions_sql) > 0 THEN array_to_string(dimensions_sql, ', ') || ',' ELSE '' END,
            direction_sql, CASE WHEN cardinality(dimensions_sql) = 0 THEN ' LIMIT 1' ELSE '' END);
    ELSIF cardinality(dimensions_sql) = 0 THEN
        out_sql := format(
            'SELECT source AS record_value, source.%1$I AS sort_period, source.%2$I AS sort_recorder, '
            'source.%3$I AS sort_rn FROM %4$I.%5$I AS source WHERE %6$s '
            'ORDER BY source.%1$I %7$s, source.%2$I %7$s, source.%3$I %7$s LIMIT 1',
            period_field.field_name, recorder_field.field_name, row_number_field.field_name,
            current_schema(), register_type.type_name, array_to_string(predicates_sql, ' AND '), direction_sql
        );
    ELSE
        out_sql := format(
            'SELECT DISTINCT ON (%1$s) source AS record_value, source.%2$I AS sort_period, '
            'source.%3$I AS sort_recorder, source.%4$I AS sort_rn '
            'FROM %5$I.%6$I AS source WHERE %7$s '
            'ORDER BY %1$s, source.%2$I %8$s, source.%3$I %8$s, source.%4$I %8$s',
            array_to_string(dimensions_sql, ', '), period_field.field_name,
            recorder_field.field_name, row_number_field.field_name,
            current_schema(), register_type.type_name, array_to_string(predicates_sql, ' AND '), direction_sql
        );
    END IF;
    IF in_at IS NULL AND dimensions_only THEN
        SELECT type_name, class_oid INTO slice_table FROM a_type_map
        WHERE id = (CASE in_direction WHEN 'first' THEN '3' ELSE '4' END) || right(register_type.id,4);
        IF FOUND AND a_register_balance_totals_eligible(register_type.class_oid,slice_table.class_oid) THEN
            SELECT string_agg(CASE WHEN field_name='active$' THEN 'true' ELSE format('source.%I',field_name) END,', ' ORDER BY attnum)
              INTO slice_columns FROM a_type_field_map WHERE owner_id=register_type.id;
            out_sql := format('SELECT ROW(%s)::%I.%I AS record_value,source."period$" AS sort_period,%s AS sort_recorder,%s AS sort_rn FROM %I.%I source WHERE %s',
                slice_columns,current_schema(),register_type.type_name,
                CASE WHEN register_type.typ='md_info_register' THEN 'source."recorder$"::uuid' ELSE 'NULL::uuid' END,
                CASE WHEN register_type.typ='md_info_register' THEN 'source."rn$"::bigint' ELSE 'NULL::bigint' END,
                current_schema(),slice_table.type_name,coalesce(nullif(array_to_string(array_remove(predicates_sql,'source."active$"'), ' AND '),''),'true'));
        END IF;
    END IF;
    out_bindings := jsonb_build_object(
        'at', in_at::text, 'recorder', in_at_recorder::text, 'rn', in_at_rn::text,
        'filter', filter_bindings
    );
    IF in_bind_name IS NOT NULL THEN out_bindings := jsonb_build_object(in_bind_name, out_bindings); END IF;
END;
$$ LANGUAGE plpgsql;
REVOKE ALL ON FUNCTION a_register_slice_relational_plan(text, text, timestamp without time zone, uuid, bigint, boolean, jsonb, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION a_register_slice_relational_plan(text, text, timestamp without time zone, uuid, bigint, boolean, jsonb, text) TO CURRENT_USER;

DROP PROCEDURE IF EXISTS a_call_read_register_slice CASCADE;
DROP PROCEDURE IF EXISTS a_call_read_register_slice_boundary CASCADE;
CREATE PROCEDURE a_call_read_register_slice_boundary(
    IN ctx a_ctx,
    INOUT result a_result,
    IN in_direction text,
    IN in_at timestamp without time zone,
    IN in_at_recorder uuid,
    IN in_at_rn bigint,
    IN in_inclusive boolean,
    IN in_filter jsonb,
    INOUT data anyarray
) AS
$$
DECLARE
    register_type record;
    plan_sql text;
    bind_values jsonb;
    statement text;
    encoded_data text;
    direction_sql text;
BEGIN
    IF result.failed THEN RETURN; END IF;
    SELECT tm.* INTO register_type
    FROM pg_type array_type
    JOIN pg_type element_type ON element_type.oid = array_type.typelem
    JOIN a_type_map tm ON tm.class_oid = element_type.typrelid
    WHERE array_type.oid = pg_typeof(data)::oid
      AND tm.t_typ = 't'
      AND tm.id ~ '^1[0-9a-f]{4}$'
      AND tm.typ IN ('md_info_register','md_independent_info_register');
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Typed slice read expects an array of a published information-register composite';
    END IF;
    IF data IS NULL OR coalesce(cardinality(data), 0) <> 0 THEN
        RAISE EXCEPTION 'Slice read output must be a non-null empty typed array';
    END IF;
    SELECT plan.out_sql, plan.out_bindings INTO plan_sql, bind_values
      FROM a_register_slice_relational_plan(
          register_type.id, in_direction, in_at, in_at_recorder, in_at_rn,
          in_inclusive, in_filter, NULL::text
      ) AS plan;
    direction_sql := CASE WHEN in_direction = 'last' THEN 'DESC' ELSE 'ASC' END;
    statement := format(
        'SELECT coalesce(array_agg(chosen.record_value ORDER BY chosen.sort_period %1$s, '
        'chosen.sort_recorder %1$s, chosen.sort_rn %1$s), ARRAY[]::%2$I.%3$I[]) '
        'FROM (%4$s) AS chosen',
        direction_sql, current_schema(), register_type.type_name, plan_sql
    );
    SELECT a_execute_rls_register_array_query(
        statement, current_schema(), bind_values
    ) INTO encoded_data;
    EXECUTE format('SELECT $1::%I.%I[]', current_schema(), register_type.type_name)
        INTO data USING encoded_data;
EXCEPTION WHEN others THEN
    CALL a_log_debug(result.msg, ctx.is_debug, 'SQL Error:' || SQLSTATE || '-' || SQLERRM);
    CALL a_log_error(result.msg, result.failed, SQLERRM);
END;
$$ LANGUAGE plpgsql;

-- The web route has a fixed JSON result. The typed array lives in a polymorphic call
-- so its cached PL/pgSQL expressions are specialized for each register row type.
CREATE OR REPLACE PROCEDURE a_read_independent_slice_json(IN ctx a_ctx, INOUT result a_result, IN type_id text,
    IN direction text, IN at_period timestamp, IN inclusive boolean, IN source_filter jsonb, IN records anyarray,
    INOUT rows_json jsonb) AS $$
BEGIN
    CALL a_call_read_register_slice_boundary(ctx,result,direction,at_period,NULL::uuid,NULL::bigint,inclusive,source_filter,records);
    IF NOT result.failed THEN
        EXECUTE format('SELECT coalesce(jsonb_agg(%s), ''[]''::jsonb) FROM unnest($1) AS target',
            a_conf_full_json_expr(type_id,'target',false)) INTO rows_json USING records;
    END IF;
END;
$$ LANGUAGE plpgsql;

CREATE PROCEDURE a_call_read_register_slice(
    IN ctx a_ctx,
    INOUT result a_result,
    IN in_direction text,
    IN in_at timestamp without time zone,
    IN in_at_recorder uuid,
    IN in_at_rn bigint,
    IN in_filter jsonb,
    INOUT data anyarray
) AS
$$
BEGIN
    CALL a_call_read_register_slice_boundary(
        ctx, result, in_direction, in_at, in_at_recorder, in_at_rn,
        true, in_filter, data
    );
END;
$$ LANGUAGE plpgsql;

-- Turnovers over an explicit interval. Low-authority reads always aggregate
-- the RLS-visible authoritative movements. The generated $turnover storage is
-- maintained for privileged internals, but it is not an independent authority.
DROP FUNCTION IF EXISTS a_register_turnovers_relational_plan(text, timestamp without time zone, uuid, timestamp without time zone, uuid, boolean, boolean, text, jsonb, text) CASCADE;
CREATE FUNCTION a_register_turnovers_relational_plan(
    in_turnover_type_id text,
    in_begin timestamp without time zone,
    in_begin_recorder uuid,
    in_end timestamp without time zone,
    in_end_recorder uuid,
    in_include_begin boolean,
    in_include_end boolean,
    in_periodicity text,
    in_filter jsonb,
    in_bind_name text,
    OUT out_sql text,
    OUT out_bindings jsonb
) AS
$$
DECLARE
    turnover_type record;
    register_type record;
    field record;
    period_field record;
    recorder_field record;
    filter_entry record;
    group_sql text[] := '{}';
    row_values_sql text[] := '{}';
    predicates_sql text[] := '{}';
    nonzero_sql text[] := '{}';
    value_sql text;
    value_text text;
    filter_bindings jsonb := '{}'::jsonb;
    bind_root_sql text;
    begin_bind_sql text;
    begin_recorder_bind_sql text;
    end_bind_sql text;
    end_recorder_bind_sql text;
    bucket_sql text;
BEGIN
    SELECT * INTO turnover_type FROM a_type_map
    WHERE id = in_turnover_type_id AND t_typ = 't'
      AND id ~ '^6[0-9a-f]{4}$' AND typ = 'md_turnover_register';
    IF NOT FOUND THEN RAISE EXCEPTION 'Relational turnover expects a published $turnover type'; END IF;
    SELECT * INTO register_type FROM a_type_map
    WHERE id = '1' || right(turnover_type.id, 4) AND typ = 'md_turnover_register';
    IF NOT FOUND THEN RAISE EXCEPTION 'Turnover source register is absent'; END IF;
    IF in_periodicity NOT IN ('none','second','minute','hour','day','week','ten_days','month','quarter','half_year','year','recorder','auto') OR in_periodicity IS NULL THEN
        RAISE EXCEPTION 'Unsupported turnover periodicity: %',in_periodicity;
    END IF;
    IF jsonb_typeof(in_filter) IS DISTINCT FROM 'object' THEN
        RAISE EXCEPTION 'Turnover filter must be a JSON object keyed by dimension field id';
    END IF;
    IF in_begin IS NOT NULL AND in_include_begin IS NULL OR in_end IS NOT NULL AND in_include_end IS NULL THEN
        RAISE EXCEPTION 'Turnover boundary requires an explicit inclusive flag';
    END IF;
    IF in_begin_recorder IS NOT NULL AND in_begin IS NULL OR in_end_recorder IS NOT NULL AND in_end IS NULL THEN
        RAISE EXCEPTION 'Turnover document position requires a period';
    END IF;
    IF in_begin IS NOT NULL AND date_trunc('milliseconds', in_begin) IS DISTINCT FROM in_begin
       OR in_end IS NOT NULL AND date_trunc('milliseconds', in_end) IS DISTINCT FROM in_end THEN
        RAISE EXCEPTION 'Turnover boundary exceeds published millisecond precision';
    END IF;
    IF in_bind_name IS NOT NULL AND in_bind_name !~ '^[a-z][a-z0-9_]{0,31}$' THEN
        RAISE EXCEPTION 'Invalid register plan binding name';
    END IF;
    SELECT * INTO period_field FROM a_type_field_map
    WHERE owner_id = register_type.id AND field_name = 'period$';
    IF NOT FOUND THEN RAISE EXCEPTION 'Turnover source period is absent'; END IF;
    SELECT * INTO recorder_field FROM a_type_field_map
    WHERE owner_id = register_type.id AND field_name = 'recorder$';
    IF NOT FOUND OR recorder_field.field_type_t_typ NOT IN ('f', 'u') THEN
        RAISE EXCEPTION 'Turnover source typed recorder is absent';
    END IF;
    IF in_begin_recorder IS NOT NULL OR in_end_recorder IS NOT NULL THEN
        EXECUTE format('SELECT a_register_recorder_value($1, NULL::%1$I.%2$I, false), a_register_recorder_value($2, NULL::%1$I.%2$I, false)',
            current_schema(), recorder_field.field_type_name) USING in_begin_recorder, in_end_recorder;
    END IF;
    bind_root_sql := CASE WHEN in_bind_name IS NULL THEN '$2' ELSE format('($2 -> %L)', in_bind_name) END;
    begin_bind_sql := format('(%s ->> ''begin'')::%I.%I', bind_root_sql, current_schema(), period_field.field_type_name);
    end_bind_sql := format('(%s ->> ''end'')::%I.%I', bind_root_sql, current_schema(), period_field.field_type_name);
    begin_recorder_bind_sql := format('(%s ->> ''begin_recorder'')::%I.%I', bind_root_sql, current_schema(), recorder_field.field_type_name);
    end_recorder_bind_sql := format('(%s ->> ''end_recorder'')::%I.%I', bind_root_sql, current_schema(), recorder_field.field_type_name);

    predicates_sql := predicates_sql || format('source.%I', 'active$');
    FOR filter_entry IN SELECT key, value FROM jsonb_each(in_filter) LOOP
        SELECT * INTO field FROM a_type_field_map
        WHERE owner_id = turnover_type.id AND field_id = filter_entry.key AND field_typ = 'd';
        IF NOT FOUND THEN
            RAISE EXCEPTION 'Turnover filter contains unknown or non-dimension field id %', filter_entry.key;
        END IF;
        IF jsonb_typeof(filter_entry.value)='object' AND filter_entry.value ? 'members' THEN
            predicates_sql := array_append(predicates_sql,a_register_filter_predicate('source',field.field_name,field.field_type_id,field.field_typ,filter_entry.value));
            CONTINUE;
        END IF;
        value_sql := a_conf_json_value_sql('field', field.field_type_id, field.field_typ, filter_entry.value);
        EXECUTE format('SELECT (%s)::text', value_sql) INTO value_text;
        filter_bindings := jsonb_set(filter_bindings, ARRAY[filter_entry.key],
            coalesce(to_jsonb(value_text), 'null'::jsonb));
        predicates_sql := predicates_sql || CASE WHEN value_text IS NULL AND field.field_type_t_typ IN ('s','c','r') THEN
            format('source.%I IS NOT DISTINCT FROM NULL', field.field_name)
        WHEN value_text IS NULL THEN
            format('source.%I IS NULL', field.field_name)
        ELSE format(
            'source.%1$I = ((%2$s -> ''filter'' ->> %3$L)::%4$I.%5$I)',
            field.field_name, bind_root_sql, filter_entry.key, current_schema(), field.field_type_name
        ) END;
    END LOOP;
    IF in_begin IS NOT NULL THEN
        predicates_sql := predicates_sql || CASE WHEN in_begin_recorder IS NULL THEN format(
            'source.%1$I %2$s %3$s', period_field.field_name,
            CASE WHEN in_include_begin THEN '>=' ELSE '>' END, begin_bind_sql
        ) ELSE format(
            '(source.%1$I, source.%2$I) %3$s (%4$s, %5$s)',
            period_field.field_name, recorder_field.field_name,
            CASE WHEN in_include_begin THEN '>=' ELSE '>' END,
            begin_bind_sql, begin_recorder_bind_sql
        ) END;
    END IF;
    IF in_end IS NOT NULL THEN
        predicates_sql := predicates_sql || CASE WHEN in_end_recorder IS NULL THEN format(
            'source.%1$I %2$s %3$s', period_field.field_name,
            CASE WHEN in_include_end THEN '<=' ELSE '<' END, end_bind_sql
        ) ELSE format(
            '(source.%1$I, source.%2$I) %3$s (%4$s, %5$s)',
            period_field.field_name, recorder_field.field_name,
            CASE WHEN in_include_end THEN '<=' ELSE '<' END,
            end_bind_sql, end_recorder_bind_sql
        ) END;
    END IF;

    bucket_sql := CASE in_periodicity
        WHEN 'ten_days' THEN 'date_trunc(''month'',source."period$") + least(2,(extract(day FROM source."period$")::integer-1)/10)*interval ''10 days'''
        WHEN 'half_year' THEN 'date_trunc(''year'',source."period$") + CASE WHEN extract(month FROM source."period$")>6 THEN interval ''6 months'' ELSE interval ''0'' END'
        WHEN 'recorder' THEN 'source."period$"'
        WHEN 'none' THEN format('coalesce(%s,%s,timestamp ''0001-01-01'')',begin_bind_sql,end_bind_sql)
        WHEN 'auto' THEN format('coalesce(%s,%s,timestamp ''0001-01-01'')',begin_bind_sql,end_bind_sql)
        ELSE format('date_trunc(%L,source."period$")',in_periodicity)
    END;
    IF in_periodicity='recorder' THEN group_sql := ARRAY[bucket_sql,'source."recorder$"'];
    ELSIF in_periodicity NOT IN ('none','auto') THEN
        bucket_sql := format('greatest(%s,%s)',begin_bind_sql,bucket_sql);
        group_sql := array_append(group_sql,bucket_sql);
    END IF;
    FOR field IN SELECT * FROM a_type_field_map
        WHERE owner_id = turnover_type.id ORDER BY attnum
    LOOP
        IF field.field_name = 'period$' THEN
            row_values_sql := row_values_sql || format(
                '%s::%I.%I', bucket_sql, current_schema(), field.field_type_name
            );
        ELSIF field.field_typ = 'd' THEN
            group_sql := group_sql || format('source.%I', field.field_name);
            row_values_sql := row_values_sql || format('source.%I', field.field_name);
        ELSIF field.field_typ = 'r' THEN
            row_values_sql := row_values_sql || format(
                'sum(source.%1$I)::%2$I.%3$I',
                field.field_name, current_schema(), field.field_type_name
            );
            nonzero_sql := nonzero_sql || format('sum(source.%I) <> 0', field.field_name);
        ELSE
            RAISE EXCEPTION 'Turnover output contains an unsupported field %', field.field_name;
        END IF;
    END LOOP;
    out_sql := format(
        'SELECT ROW(%1$s)::%2$I.%3$I AS record_value FROM %2$I.%4$I AS source WHERE %5$s%6$s%7$s',
        array_to_string(row_values_sql, ', '), current_schema(), turnover_type.type_name,
        register_type.type_name, array_to_string(predicates_sql, ' AND '),
        CASE WHEN cardinality(group_sql) = 0 THEN '' ELSE ' GROUP BY ' || array_to_string(group_sql, ', ') END,
        CASE WHEN cardinality(nonzero_sql) = 0 THEN '' ELSE ' HAVING ' || array_to_string(nonzero_sql, ' OR ') END
    );
    out_bindings := jsonb_build_object(
        'begin', in_begin::text, 'begin_recorder', in_begin_recorder::text,
        'end', in_end::text, 'end_recorder', in_end_recorder::text, 'filter', filter_bindings
    );
    IF in_bind_name IS NOT NULL THEN out_bindings := jsonb_build_object(in_bind_name, out_bindings); END IF;
END;
$$ LANGUAGE plpgsql;
REVOKE ALL ON FUNCTION a_register_turnovers_relational_plan(text, timestamp without time zone, uuid, timestamp without time zone, uuid, boolean, boolean, text, jsonb, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION a_register_turnovers_relational_plan(text, timestamp without time zone, uuid, timestamp without time zone, uuid, boolean, boolean, text, jsonb, text) TO CURRENT_USER;

DROP PROCEDURE IF EXISTS a_call_read_register_turnovers CASCADE;
DROP PROCEDURE IF EXISTS a_call_read_register_turnovers_boundary CASCADE;
CREATE PROCEDURE a_call_read_register_turnovers_boundary(
    IN ctx a_ctx,
    INOUT result a_result,
    IN in_begin timestamp without time zone,
    IN in_begin_recorder uuid,
    IN in_end timestamp without time zone,
    IN in_end_recorder uuid,
    IN in_include_begin boolean,
    IN in_include_end boolean,
    IN in_periodicity text,
    IN in_filter jsonb,
    INOUT data anyarray
) AS
$$
DECLARE
    turnover_type record;
    plan_sql text;
    bind_values jsonb;
    statement text;
    encoded_data text;
BEGIN
    IF result.failed THEN RETURN; END IF;
    SELECT tm.* INTO turnover_type
    FROM pg_type array_type
    JOIN pg_type element_type ON element_type.oid = array_type.typelem
    JOIN a_type_map tm ON tm.class_oid = element_type.typrelid
    WHERE array_type.oid = pg_typeof(data)::oid
      AND tm.t_typ = 't'
      AND tm.id ~ '^6[0-9a-f]{4}$'
      AND tm.typ = 'md_turnover_register';
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Typed turnover read expects an array of a published $turnover composite';
    END IF;
    IF data IS NULL OR coalesce(cardinality(data), 0) <> 0 THEN
        RAISE EXCEPTION 'Turnover output must be a non-null empty typed array';
    END IF;
    SELECT plan.out_sql, plan.out_bindings INTO plan_sql, bind_values
      FROM a_register_turnovers_relational_plan(
          turnover_type.id, in_begin, in_begin_recorder, in_end, in_end_recorder,
          in_include_begin, in_include_end, in_periodicity, in_filter, NULL::text
      ) AS plan;
    statement := format(
        'SELECT coalesce(array_agg(aggregated.record_value ORDER BY aggregated.record_value), ARRAY[]::%1$I.%2$I[]) '
        'FROM (%3$s) AS aggregated',
        current_schema(), turnover_type.type_name, plan_sql
    );
    SELECT a_execute_rls_register_array_query(
        statement, current_schema(), bind_values
    ) INTO encoded_data;
    EXECUTE format('SELECT $1::%I.%I[]', current_schema(), turnover_type.type_name)
        INTO data USING encoded_data;
EXCEPTION WHEN others THEN
    CALL a_log_debug(result.msg, ctx.is_debug, 'SQL Error:' || SQLSTATE || '-' || SQLERRM);
    CALL a_log_error(result.msg, result.failed, SQLERRM);
END;
$$ LANGUAGE plpgsql;

CREATE PROCEDURE a_call_read_register_turnovers(
    IN ctx a_ctx,
    INOUT result a_result,
    IN in_begin timestamp without time zone,
    IN in_end timestamp without time zone,
    IN in_include_begin boolean,
    IN in_include_end boolean,
    IN in_periodicity text,
    IN in_filter jsonb,
    INOUT data anyarray
) AS
$$
BEGIN
    CALL a_call_read_register_turnovers_boundary(
        ctx, result, in_begin, NULL::uuid, in_end, NULL::uuid,
        in_include_begin, in_include_end, in_periodicity, in_filter, data
    );
END;
$$ LANGUAGE plpgsql;

-- Verified RLS projection state for fast runtime eligibility checks.
-- Every runtime check re-verifies live pg_class RLS/FORCE flags on both relations,
-- live pg_policy digests on both relations, and live pg_proc volatility of all
-- policy dependencies, falling back automatically to full inspection on any mismatch.
DROP TABLE IF EXISTS a_register_policy_projection CASCADE;
CREATE TABLE a_register_policy_projection (
    register_oid oid NOT NULL,
    totals_oid oid NOT NULL,
    eligible boolean NOT NULL,
    main_rls boolean NOT NULL,
    main_force_rls boolean NOT NULL,
    totals_rls boolean NOT NULL,
    totals_force_rls boolean NOT NULL,
    main_policy_digest text NOT NULL,
    totals_policy_digest text NOT NULL,
    dep_func_oids oid[] NOT NULL,
    dep_func_sig text NOT NULL,
    PRIMARY KEY (register_oid, totals_oid)
);
ALTER TABLE a_register_policy_projection ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE a_register_policy_projection FROM PUBLIC, r1_runtime;

-- A total is admissible only if every main-row Select predicate is constant
-- within its dimension group. Project the exact policies, including roles and
-- permissive/restrictive composition; never add an independent allow policy.
CREATE OR REPLACE FUNCTION a_register_balance_policy_projectable(in_register_oid oid)
RETURNS boolean AS $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_class WHERE oid=in_register_oid AND relrowsecurity) THEN RETURN false; END IF;
    -- A missing expression cannot establish an equivalent readable totals policy.
    IF EXISTS (SELECT FROM pg_policy WHERE polrelid=in_register_oid AND polcmd IN ('r','*') AND polqual IS NULL) THEN
        RETURN false;
    END IF;
    IF EXISTS (
        SELECT 1 FROM pg_policy p JOIN pg_depend d ON d.classid='pg_policy'::regclass AND d.objid=p.oid
        LEFT JOIN a_type_field_map f ON f.attnum=d.refobjsubid
            AND f.owner_id=(SELECT id FROM a_type_map WHERE class_oid=in_register_oid)
        WHERE p.polrelid=in_register_oid AND p.polcmd IN ('r','*')
          AND d.refclassid='pg_class'::regclass AND d.refobjid=in_register_oid AND d.deptype='n'
          AND (d.refobjsubid=0 OR f.field_typ IS DISTINCT FROM 'd')
    ) THEN RETURN false; END IF;
    -- Inspect actual parsed expressions, including built-ins whose pinned
    -- dependencies do not appear in pg_depend. Volatile predicates cannot be
    -- proven constant across movements with identical dimensions.
    IF EXISTS (
        SELECT FROM pg_proc fn WHERE fn.provolatile='v' AND fn.oid = ANY(ARRAY(
            SELECT ids[1]::oid FROM pg_policy p
            CROSS JOIN LATERAL regexp_matches(p.polqual::text, ':(?:funcid|opfuncid) ([0-9]+)', 'g') ids
            WHERE p.polrelid=in_register_oid AND p.polcmd IN ('r','*')
        ))
    ) THEN RETURN false; END IF;
    RETURN true;
END;
$$ LANGUAGE plpgsql STABLE PARALLEL RESTRICTED;

-- Full catalog verification used at publication/refresh time and as automatic
-- fallback whenever live RLS flags, policies, or dependency volatility drift.
CREATE OR REPLACE FUNCTION a_register_balance_totals_eligible_full(in_register_oid oid, in_totals_oid oid)
RETURNS boolean AS $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM a_type_map main JOIN a_type_map totals ON ((main.typ='md_accumulation_register' AND totals.id='5'||right(main.id,4)) OR
            (main.typ IN ('md_info_register','md_independent_info_register') AND totals.id IN ('3'||right(main.id,4),'4'||right(main.id,4))))
        JOIN pg_class storage ON storage.oid=totals.class_oid AND storage.relrowsecurity
        JOIN pg_class source ON source.oid=main.class_oid AND source.relforcerowsecurity=storage.relforcerowsecurity
        WHERE main.class_oid=in_register_oid AND totals.class_oid=in_totals_oid
          AND main.id ~ '^1[0-9a-f]{4}$' AND main.t_typ='t' AND totals.t_typ='t'
    ) OR NOT a_register_balance_policy_projectable(in_register_oid) THEN RETURN false; END IF;
    -- Query-time equality prevents a stale projection from changing authority
    -- after an out-of-band policy edit. Missing/different/extra policies fail closed.
    IF EXISTS (
        SELECT 1 FROM (SELECT * FROM pg_policy WHERE polrelid=in_register_oid AND polcmd IN ('r','*')) p
        FULL JOIN (SELECT * FROM pg_policy WHERE polrelid=in_totals_oid) t
            ON t.polname='a_balance_rls_'||md5(p.polname)
        WHERE (p.oid IS NULL OR t.oid IS NULL
            OR p.polroles IS DISTINCT FROM t.polroles OR p.polpermissive IS DISTINCT FROM t.polpermissive
            OR t.polcmd<>'r' OR p.polqual IS NULL OR t.polqual IS NULL OR pg_get_expr(p.polqual,p.polrelid) IS DISTINCT FROM pg_get_expr(t.polqual,t.polrelid))
    ) THEN RETURN false; END IF;
    RETURN true;
END;
$$ LANGUAGE plpgsql STABLE PARALLEL RESTRICTED;

-- Recompute verified projection rows without creating or dropping any policies.
-- Called after policy publication and after restoring a schema with new OIDs.
CREATE OR REPLACE PROCEDURE a_refresh_balance_policy_projection() AS $$
DECLARE
    owner record;
    v_eligible boolean;
    v_main_digest text;
    v_totals_digest text;
    v_dep_func_oids oid[];
    v_dep_func_sig text;
BEGIN
    DELETE FROM a_register_policy_projection;
    FOR owner IN SELECT main.class_oid AS main_oid, totals.class_oid AS totals_oid,
        main_rel.relrowsecurity AS main_rls,
        main_rel.relforcerowsecurity AS main_force_rls,
        totals_rel.relrowsecurity AS totals_rls,
        totals_rel.relforcerowsecurity AS totals_force_rls
        FROM a_type_map main JOIN a_type_map totals
        ON ((main.typ='md_accumulation_register' AND totals.id='5'||right(main.id,4)) OR
            (main.typ IN ('md_info_register','md_independent_info_register') AND totals.id IN ('3'||right(main.id,4),'4'||right(main.id,4))))
        JOIN pg_class main_rel ON main_rel.oid=main.class_oid
        JOIN pg_class totals_rel ON totals_rel.oid=totals.class_oid
        WHERE main.id ~ '^1[0-9a-f]{4}$' AND main.t_typ='t' AND totals.t_typ='t'
    LOOP
        v_eligible := a_register_balance_totals_eligible_full(owner.main_oid, owner.totals_oid);
        SELECT coalesce(md5(string_agg(
            format('%s|%L|%s|%s|%s|%L', pol.oid, pol.polname, pol.polcmd, pol.polpermissive,
                coalesce(array_to_string(pol.polroles::oid[], ','), ''), pol.polqual::text),
            E'\n' ORDER BY pol.polname, pol.oid
        )), '')
          INTO v_main_digest
          FROM pg_catalog.pg_policy pol
         WHERE pol.polrelid = owner.main_oid AND pol.polcmd IN ('r', '*');
        SELECT coalesce(md5(string_agg(
            format('%s|%L|%s|%s|%s|%L', pol.oid, pol.polname, pol.polcmd, pol.polpermissive,
                coalesce(array_to_string(pol.polroles::oid[], ','), ''), pol.polqual::text),
            E'\n' ORDER BY pol.polname, pol.oid
        )), '')
          INTO v_totals_digest
          FROM pg_catalog.pg_policy pol
         WHERE pol.polrelid = owner.totals_oid;
        SELECT coalesce(array_agg(DISTINCT ids[1]::oid ORDER BY ids[1]::oid), '{}'::oid[])
          INTO v_dep_func_oids
          FROM pg_catalog.pg_policy pol
         CROSS JOIN LATERAL regexp_matches(pol.polqual::text, ':(?:funcid|opfuncid) ([0-9]+)', 'g') ids
         WHERE pol.polrelid = owner.main_oid AND pol.polcmd IN ('r', '*');
        SELECT coalesce(
            string_agg(dep.fn_oid::text || ':' || coalesce(fn.provolatile::text, '?'), ',' ORDER BY dep.fn_oid),
            ''
        )
          INTO v_dep_func_sig
          FROM unnest(v_dep_func_oids) AS dep(fn_oid)
          LEFT JOIN pg_catalog.pg_proc fn ON fn.oid = dep.fn_oid;
        INSERT INTO a_register_policy_projection(
            register_oid, totals_oid, eligible,
            main_rls, main_force_rls, totals_rls, totals_force_rls,
            main_policy_digest, totals_policy_digest, dep_func_oids, dep_func_sig
        ) VALUES (
            owner.main_oid, owner.totals_oid, v_eligible,
            owner.main_rls, owner.main_force_rls, owner.totals_rls, owner.totals_force_rls,
            v_main_digest, v_totals_digest, v_dep_func_oids, v_dep_func_sig
        );
    END LOOP;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE PROCEDURE a_call_conf_publish_balance_policies() AS $$
DECLARE
    owner record;
    policy record;
    existing record;
    roles_sql text;
    policy_name text;
BEGIN
    -- Bind durable options to the metadata identity, not to a table OID
    -- that can change during publication. Existing balances start current-only.
    DELETE FROM a_register_balance_options o WHERE NOT EXISTS (
        SELECT FROM a_type_map m WHERE m.id=o.type_id AND m.t_typ='t' AND m.typ='md_accumulation_register');
    INSERT INTO a_register_balance_options(type_id)
        SELECT id FROM a_type_map WHERE t_typ='t' AND typ='md_accumulation_register' AND id ~ '^1[0-9a-f]{4}$'
        ON CONFLICT DO NOTHING;
    FOR owner IN SELECT main.class_oid AS main_oid, totals.class_oid AS totals_oid,
        main_rel.relforcerowsecurity = totals_rel.relforcerowsecurity AS force_matches,
        totals.type_name AS totals_name FROM a_type_map main JOIN a_type_map totals
        ON ((main.typ='md_accumulation_register' AND totals.id='5'||right(main.id,4)) OR
            (main.typ IN ('md_info_register','md_independent_info_register') AND totals.id IN ('3'||right(main.id,4),'4'||right(main.id,4))))
        JOIN pg_class main_rel ON main_rel.oid=main.class_oid
        JOIN pg_class totals_rel ON totals_rel.oid=totals.class_oid
        WHERE main.id ~ '^1[0-9a-f]{4}$' AND main.t_typ='t' AND totals.t_typ='t'
    LOOP
        FOR existing IN SELECT polname FROM pg_policy WHERE polrelid=owner.totals_oid LOOP
            IF existing.polname NOT LIKE 'a_balance_rls_%' THEN
                RAISE EXCEPTION 'Balance table % has an independent policy %', owner.totals_name, existing.polname;
            END IF;
            EXECUTE format('DROP POLICY %I ON %I.%I', existing.polname,current_schema(),owner.totals_name);
        END LOOP;
        IF NOT owner.force_matches OR NOT a_register_balance_policy_projectable(owner.main_oid) THEN CONTINUE; END IF;
        BEGIN
            FOR policy IN SELECT * FROM pg_policy WHERE polrelid=owner.main_oid AND polcmd IN ('r','*') LOOP
                SELECT string_agg(CASE WHEN role_id=0 THEN 'PUBLIC' ELSE quote_ident(pg_get_userbyid(role_id)) END, ', ')
                INTO roles_sql FROM unnest(policy.polroles) role_id;
                policy_name := 'a_balance_rls_' || md5(policy.polname);
                EXECUTE format('CREATE POLICY %I ON %I.%I AS %s FOR SELECT TO %s USING (%s)',
                    policy_name,current_schema(),owner.totals_name,
                    CASE WHEN policy.polpermissive THEN 'PERMISSIVE' ELSE 'RESTRICTIVE' END,
                    roles_sql,pg_get_expr(policy.polqual,policy.polrelid));
            END LOOP;
        EXCEPTION WHEN undefined_column OR undefined_table THEN
            -- A correlated, table-qualified expression may not be portable.
            -- Roll back every projected policy in this block; use movements.
            NULL;
        END;
    END LOOP;
    CALL a_refresh_balance_policy_projection();
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION a_register_balance_totals_eligible(in_register_oid oid,in_totals_oid oid)
RETURNS boolean AS $$
DECLARE
    cached_eligible boolean;
BEGIN
    SELECT p.eligible
      INTO cached_eligible
      FROM a_register_policy_projection p
      JOIN pg_catalog.pg_class main_rel
        ON main_rel.oid = p.register_oid
       AND main_rel.relrowsecurity = p.main_rls
       AND main_rel.relforcerowsecurity = p.main_force_rls
      JOIN pg_catalog.pg_class totals_rel
        ON totals_rel.oid = p.totals_oid
       AND totals_rel.relrowsecurity = p.totals_rls
       AND totals_rel.relforcerowsecurity = p.totals_force_rls
     WHERE p.register_oid = in_register_oid
       AND p.totals_oid = in_totals_oid
       AND p.main_policy_digest = coalesce((
           SELECT md5(string_agg(
               format('%s|%L|%s|%s|%s|%L', pol.oid, pol.polname, pol.polcmd, pol.polpermissive,
                   coalesce(array_to_string(pol.polroles::oid[], ','), ''), pol.polqual::text),
               E'\n' ORDER BY pol.polname, pol.oid
           ))
             FROM pg_catalog.pg_policy pol
            WHERE pol.polrelid = p.register_oid AND pol.polcmd IN ('r', '*')
       ), '')
       AND p.totals_policy_digest = coalesce((
           SELECT md5(string_agg(
               format('%s|%L|%s|%s|%s|%L', pol.oid, pol.polname, pol.polcmd, pol.polpermissive,
                   coalesce(array_to_string(pol.polroles::oid[], ','), ''), pol.polqual::text),
               E'\n' ORDER BY pol.polname, pol.oid
           ))
             FROM pg_catalog.pg_policy pol
            WHERE pol.polrelid = p.totals_oid
       ), '')
       AND (
           (cardinality(p.dep_func_oids) = 0 AND p.dep_func_sig = '')
           OR p.dep_func_sig = coalesce((
               SELECT string_agg(dep.fn_oid::text || ':' || coalesce(fn.provolatile::text, '?'), ',' ORDER BY dep.fn_oid)
                 FROM unnest(p.dep_func_oids) AS dep(fn_oid)
                 LEFT JOIN pg_catalog.pg_proc fn ON fn.oid = dep.fn_oid
           ), '')
       );
    IF FOUND THEN
        RETURN cached_eligible;
    END IF;
    RETURN a_register_balance_totals_eligible_full(in_register_oid, in_totals_oid);
END;
$$ LANGUAGE plpgsql STABLE SECURITY DEFINER PARALLEL RESTRICTED;
-- Only the eligibility bit crosses the runtime role boundary. Bind the metadata
-- lookup to the schema that owns this function even when the caller changes its path.
DO $path$ BEGIN
    EXECUTE format('ALTER FUNCTION %1$I.a_register_balance_totals_eligible(oid,oid) SET search_path = pg_catalog, %1$I, pg_temp', current_schema());
END $path$;
REVOKE ALL ON FUNCTION a_register_balance_policy_projectable(oid), a_register_balance_totals_eligible_full(oid,oid), a_register_balance_totals_eligible(oid,oid) FROM PUBLIC, r1_runtime;
REVOKE ALL ON PROCEDURE a_call_conf_publish_balance_policies(), a_refresh_balance_policy_projection() FROM PUBLIC, r1_runtime;
GRANT EXECUTE ON FUNCTION a_register_balance_policy_projectable(oid), a_register_balance_totals_eligible_full(oid,oid), a_register_balance_totals_eligible(oid,oid) TO CURRENT_USER;
GRANT EXECUTE ON FUNCTION a_register_balance_totals_eligible(oid,oid) TO r1_runtime;
GRANT EXECUTE ON PROCEDURE a_call_conf_publish_balance_policies(), a_refresh_balance_policy_projection() TO CURRENT_USER;

-- This function exposes only calculation limits. Never expose the dirty
-- movement month, movements or totals through the definer's privileges.
CREATE OR REPLACE FUNCTION a_register_balance_limits(in_register_oid oid,
    OUT first_period timestamp, OUT last_period timestamp, OUT use_present boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER PARALLEL RESTRICTED AS $limits$
DECLARE enabled boolean;
BEGIN
    IF (current_setting('role')='r1_runtime' OR session_user='r1_runtime')
        AND NOT has_table_privilege('r1_runtime',in_register_oid,'SELECT') THEN
        RAISE EXCEPTION 'Register is unavailable' USING ERRCODE='insufficient_privilege';
    END IF;
    SELECT o.first_period,o.last_period,o.use_present,o.use_totals
      INTO STRICT first_period,last_period,use_present,enabled
      FROM a_type_map t JOIN a_register_balance_options o ON o.type_id=t.id
     WHERE t.class_oid=in_register_oid AND t.t_typ='t' AND t.typ='md_accumulation_register';
    IF NOT enabled THEN RAISE EXCEPTION 'Use of totals disabled'; END IF;
END $limits$;
DO $$ BEGIN
    EXECUTE format('ALTER FUNCTION %I.a_register_balance_limits(oid) SET search_path = pg_catalog, %I, pg_temp',
        current_schema(),current_schema());
END $$;

DROP FUNCTION IF EXISTS a_register_balance_prefer_tail(oid, oid, timestamp without time zone) CASCADE;
DROP FUNCTION IF EXISTS a_register_balance_prefer_tail(oid, oid, timestamp without time zone, uuid, boolean) CASCADE;
-- Selection depends only on settings, policy equivalence and the boundary.
-- Keep the physical anchor distinct from the requested return timestamp.
CREATE OR REPLACE FUNCTION a_register_balance_period(
    in_register_oid oid, in_totals_oid oid, in_at timestamp, in_at_recorder uuid, in_inclusive boolean,
    OUT anchor timestamp, OUT use_tail boolean, OUT use_forward boolean,
    OUT lo_ts timestamp, OUT hi_ts timestamp, OUT at_ts timestamp, OUT at_rec uuid,
    OUT rec_excl uuid, OUT rec_incl uuid, OUT is_inc boolean
) LANGUAGE plpgsql STABLE SECURITY INVOKER PARALLEL RESTRICTED AS $period$
DECLARE
    limits record;
    candidate timestamp;
    present CONSTANT timestamp := timestamp '3999-11-01';
BEGIN
    IF in_at_recorder IS NOT NULL AND in_at IS NULL THEN
        RAISE EXCEPTION 'Balance document position requires a period';
    END IF;
    SELECT * INTO STRICT limits FROM a_register_balance_limits(in_register_oid);
    IF a_register_balance_totals_eligible(in_register_oid,in_totals_oid) THEN
        candidate := date_trunc('month',in_at);
        IF in_at <> candidate OR in_at_recorder IS NOT NULL OR in_inclusive THEN
            candidate := candidate + interval '1 month';
        END IF;
        IF candidate <= limits.last_period THEN
            IF limits.first_period IS NULL OR candidate >= limits.first_period THEN
                anchor := candidate;
            END IF;
        ELSIF limits.use_present THEN
            anchor := present;
        ELSE
            anchor := limits.last_period;
        END IF;
    END IF;
    at_ts := in_at;
    at_rec := in_at_recorder;
    is_inc := in_inclusive;
    rec_excl := coalesce(at_rec,'00000000-0000-0000-0000-000000000000'::uuid);
    rec_incl := coalesce(at_rec,'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid);
    -- Current balances cover the full T2 timestamp domain, including years
    -- beyond the physical current-balance marker.
    lo_ts := coalesce(anchor,'-infinity');
    hi_ts := CASE WHEN anchor=present THEN 'infinity'::timestamp ELSE anchor END;
    use_tail := false;
    use_forward := false;
    IF at_ts IS NULL THEN
        use_forward := anchor IS DISTINCT FROM present;
    ELSIF anchor IS NULL THEN
        use_forward := true;
    ELSIF anchor <> present AND at_rec IS NULL AND
        (CASE WHEN is_inc THEN at_ts + interval '1 millisecond' ELSE at_ts END) = anchor THEN
        RETURN;
    ELSIF anchor=present OR at_ts < anchor THEN
        use_tail := true;
    ELSE
        use_forward := true;
    END IF;
END $period$;
DO $$ BEGIN
    EXECUTE format('ALTER FUNCTION %I.a_register_balance_period(oid,oid,timestamp,uuid,boolean) SET search_path = pg_catalog, %I, pg_temp',
        current_schema(),current_schema());
END $$;
REVOKE ALL ON FUNCTION a_register_balance_limits(oid),
    a_register_balance_period(oid,oid,timestamp,uuid,boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION a_register_balance_limits(oid),
    a_register_balance_period(oid,oid,timestamp,uuid,boolean) TO r1_runtime;

-- Resolve the period inside the statement. A prepared query sees the
-- settings, totals and movements of a single snapshot.

-- Its values are all in $2; the field map and register identity are
-- resolved under platform authority before the SELECT runs as r1_runtime.
DROP FUNCTION IF EXISTS a_register_balance_relational_plan(text, timestamp without time zone, uuid, boolean, jsonb) CASCADE;
DROP FUNCTION IF EXISTS a_register_balance_relational_plan(text, timestamp without time zone, uuid, boolean, jsonb, text) CASCADE;
CREATE FUNCTION a_register_balance_relational_plan(
    in_balance_type_id text,
    in_at timestamp without time zone,
    in_at_recorder uuid,
    in_inclusive boolean,
    in_filter jsonb,
    in_bind_name text,
    OUT out_sql text,
    OUT out_bindings jsonb
) AS
$$
DECLARE
    balance_type record;
    register_type record;
    field record;
    period_field record;
    recorder_field record;
    filter_entry record;
    exact_fields text[] := '{}';
    parts_dimensions_sql text[] := '{}';
    row_values_sql text[] := '{}';
    totals_cols_sql text[] := '{}';
    tail_cols_sql text[] := '{}';
    forward_cols text[] := '{}';
    filter_predicates_sql text[] := '{}';
    nonzero_sql text[] := '{}';
    stored_nonzero text[] := '{}';
    value_sql text;
    value_text text;
    filter_bindings jsonb := '{}'::jsonb;
    bind_root_sql text;
    period_bind_sql text;
    recorder_bind_sql text;
    tail_predicate_sql text;
    totals_where_sql text;
    movement_filter text;
    forward_predicate text;
    filter_pred text;
    filter_contradiction boolean := false;
BEGIN
    SELECT * INTO balance_type FROM a_type_map
    WHERE id = in_balance_type_id AND t_typ = 't'
      AND id ~ '^5[0-9a-f]{4}$' AND typ = 'md_accumulation_register';
    IF NOT FOUND THEN RAISE EXCEPTION 'Relational balance expects a published $balance type'; END IF;
    SELECT * INTO register_type FROM a_type_map
    WHERE id = '1' || right(balance_type.id, 4) AND typ = 'md_accumulation_register';
    IF NOT FOUND THEN RAISE EXCEPTION 'Balance source register is absent'; END IF;
    IF jsonb_typeof(in_filter) IS DISTINCT FROM 'object' THEN
        RAISE EXCEPTION 'Balance filter must be a JSON object keyed by dimension field id';
    END IF;
    IF in_at IS NOT NULL AND in_inclusive IS NULL THEN
        RAISE EXCEPTION 'Historical balance requires an explicit inclusive boundary flag';
    END IF;
    IF in_at_recorder IS NOT NULL AND in_at IS NULL THEN
        RAISE EXCEPTION 'Balance document position requires a period';
    END IF;
    IF in_at IS NOT NULL AND date_trunc('milliseconds', in_at) IS DISTINCT FROM in_at THEN
        RAISE EXCEPTION 'Balance boundary exceeds published millisecond precision';
    END IF;
    IF in_bind_name IS NOT NULL AND in_bind_name !~ '^[a-z][a-z0-9_]{0,31}$' THEN
        RAISE EXCEPTION 'Invalid register plan binding name';
    END IF;
    SELECT * INTO period_field FROM a_type_field_map
    WHERE owner_id = register_type.id AND field_name = 'period$';
    IF NOT FOUND THEN RAISE EXCEPTION 'Balance source period is absent'; END IF;
    SELECT * INTO recorder_field FROM a_type_field_map
    WHERE owner_id = register_type.id AND field_name = 'recorder$';
    IF NOT FOUND OR recorder_field.field_type_t_typ NOT IN ('f', 'u') THEN
        RAISE EXCEPTION 'Balance source typed recorder is absent';
    END IF;
    IF in_at_recorder IS NOT NULL THEN
        EXECUTE format('SELECT a_register_recorder_value($1, NULL::%I.%I, true)', current_schema(), recorder_field.field_type_name)
            USING in_at_recorder;
    END IF;

    bind_root_sql := CASE WHEN in_bind_name IS NULL THEN '$2' ELSE format('($2 -> %L)', in_bind_name) END;
    -- Validate and compile dimension filters BEFORE evaluating totals eligibility or direction choice
    -- so an empty positive membership filter short-circuits with zero movement/totals scans.
    FOR filter_entry IN SELECT key, value FROM jsonb_each(in_filter) LOOP
        SELECT * INTO field FROM a_type_field_map
        WHERE owner_id = balance_type.id AND field_id = filter_entry.key AND field_typ = 'd';
        IF NOT FOUND THEN
            RAISE EXCEPTION 'Balance filter contains unknown or non-dimension field id %', filter_entry.key;
        END IF;
        IF jsonb_typeof(filter_entry.value)='object' AND filter_entry.value ? 'members' THEN
            filter_pred := a_register_filter_predicate('source',field.field_name,field.field_type_id,field.field_typ,filter_entry.value);
            IF filter_pred = 'FALSE' THEN
                filter_contradiction := true;
            END IF;
            filter_predicates_sql := array_append(filter_predicates_sql, filter_pred);
            CONTINUE;
        END IF;
        value_sql := a_conf_json_value_sql('field', field.field_type_id, field.field_typ, filter_entry.value);
        EXECUTE format('SELECT (%s)::text', value_sql) INTO value_text;
        filter_bindings := jsonb_set(filter_bindings, ARRAY[filter_entry.key],
            coalesce(to_jsonb(value_text), 'null'::jsonb));
        filter_predicates_sql := filter_predicates_sql || CASE WHEN value_text IS NULL AND field.field_type_t_typ IN ('s','c','r') THEN
            format('source.%I IS NOT DISTINCT FROM NULL', field.field_name)
        WHEN value_text IS NULL THEN
            format('source.%I IS NULL', field.field_name)
        ELSE format(
            'source.%1$I = (SELECT (%2$s -> ''filter'' ->> %3$L)::%4$I.%5$I)',
            field.field_name, bind_root_sql, filter_entry.key, current_schema(), field.field_type_name
        ) END;
    END LOOP;

    IF filter_contradiction THEN
        out_sql := format(
            'SELECT NULL::%1$I.%2$I AS record_value FROM %1$I.%3$I AS source WHERE false',
            current_schema(), balance_type.type_name, register_type.type_name
        );
        out_bindings := jsonb_build_object(
            'at', in_at::text, 'recorder', in_at_recorder::text, 'filter', filter_bindings
        );
        IF in_bind_name IS NOT NULL THEN
            out_bindings := jsonb_build_object(in_bind_name, out_bindings);
        END IF;
        RETURN;
    END IF;

    period_bind_sql := format('(%s ->> ''at'')::%I.%I', bind_root_sql, current_schema(), period_field.field_type_name);
    recorder_bind_sql := format('(%s ->> ''recorder'')::%I.%I', bind_root_sql, current_schema(), recorder_field.field_type_name);
    FOR field IN SELECT * FROM a_type_field_map WHERE owner_id=balance_type.id ORDER BY attnum LOOP
        IF field.field_name='period$' THEN
            value_sql := format('(SELECT coalesce(at_ts,timestamp ''3999-11-01'')::%I.%I FROM balance_param)',
                current_schema(),field.field_type_name);
            row_values_sql := row_values_sql || value_sql;
            exact_fields := exact_fields || value_sql;
        ELSIF field.field_typ IN ('d','r') THEN
            value_sql := format('source.%I',field.field_name);
            exact_fields := exact_fields || value_sql;
            totals_cols_sql := totals_cols_sql || value_sql;
            IF field.field_typ='d' THEN
                parts_dimensions_sql := parts_dimensions_sql || format('parts.%I',field.field_name);
                row_values_sql := row_values_sql || format('parts.%I',field.field_name);
                tail_cols_sql := tail_cols_sql || value_sql;
                forward_cols := forward_cols || value_sql;
            ELSE
                tail_cols_sql := tail_cols_sql || format(
                    'CASE WHEN source."is_debit$" THEN -(%1$s::numeric) ELSE %1$s::numeric END',value_sql);
                forward_cols := forward_cols || format(
                    'CASE WHEN source."is_debit$" THEN %1$s::numeric ELSE -(%1$s::numeric) END',value_sql);
                row_values_sql := row_values_sql || format('sum(parts.%I)::%I.%I',
                    field.field_name,current_schema(),field.field_type_name);
                nonzero_sql := nonzero_sql || format('sum(parts.%I) <> 0',field.field_name);
                stored_nonzero := stored_nonzero || format('source.%I <> 0',field.field_name);
            END IF;
        ELSE
            RAISE EXCEPTION 'Balance output contains an unsupported field %',field.field_name;
        END IF;
    END LOOP;

    -- Keep the timestamp and recorder comparisons indexable under RLS.
    -- The reverse and forward arms are mutually exclusive. Exact openings
    -- bypass both movement arms and the aggregate.
    IF in_at_recorder IS NULL THEN
        tail_predicate_sql := format('source."period$" %s bp.at_ts AND source."period$" < bp.hi_ts',
            CASE WHEN in_inclusive THEN '>' ELSE '>=' END);
        forward_predicate := 'source."period$" >= bp.lo_ts' ||
            CASE WHEN in_at IS NULL THEN '' ELSE format(' AND source."period$" %s bp.at_ts',
                CASE WHEN in_inclusive THEN '<=' ELSE '<' END) END;
    ELSE
        tail_predicate_sql := format(
            '(source."period$",source."recorder$") %s (bp.at_ts,bp.at_rec) AND source."period$" < bp.hi_ts',
            CASE WHEN in_inclusive THEN '>' ELSE '>=' END);
        forward_predicate := format(
            'source."period$" >= bp.lo_ts AND (source."period$",source."recorder$") %s (bp.at_ts,bp.at_rec)',
            CASE WHEN in_inclusive THEN '<=' ELSE '<' END);
    END IF;
    -- Physical zeros can survive cancellation until the next rebuild. Filter
    -- only the stored input. Movements can still yield a nonzero balance.
    totals_where_sql := array_to_string(ARRAY['source."period$" = (SELECT anchor FROM balance_param)',
        '(' || array_to_string(stored_nonzero, ' OR ') || ')']
        || filter_predicates_sql, ' AND ');
    movement_filter := array_to_string(ARRAY['source."active$"'] || filter_predicates_sql,' AND ');
    out_sql := format(
        'WITH balance_param AS MATERIALIZED (SELECT * FROM %1$I.a_register_balance_period('
        '%2$L::regclass,%3$L::regclass,(%4$s)::timestamp,(%5$s)::uuid,%6$L::boolean)) '
        'SELECT ROW(%7$s)::%1$I.%8$I AS record_value FROM %1$I.%8$I source WHERE %9$s '
        'AND (SELECT NOT use_tail AND NOT use_forward FROM balance_param) '
        'UNION ALL SELECT ROW(%10$s)::%1$I.%8$I AS record_value FROM ('
        'SELECT %11$s FROM %1$I.%8$I source WHERE %9$s '
        'AND (SELECT anchor IS NOT NULL AND (use_tail OR use_forward) FROM balance_param) '
        'UNION ALL SELECT %12$s FROM balance_param bp JOIN %1$I.%13$I source ON %14$s AND %15$s '
        'WHERE (SELECT use_tail FROM balance_param) '
        'UNION ALL SELECT %16$s FROM balance_param bp JOIN %1$I.%13$I source ON %14$s AND %17$s '
        'WHERE (SELECT use_forward FROM balance_param)) parts%18$s HAVING %19$s',
        current_schema(),format('%I.%I',current_schema(),register_type.type_name),
        format('%I.%I',current_schema(),balance_type.type_name),
        period_bind_sql,recorder_bind_sql,in_inclusive,array_to_string(exact_fields,', '),balance_type.type_name,
        totals_where_sql,array_to_string(row_values_sql,', '),array_to_string(totals_cols_sql,', '),
        array_to_string(tail_cols_sql,', '),register_type.type_name,movement_filter,tail_predicate_sql,
        array_to_string(forward_cols,', '),forward_predicate,
        CASE WHEN cardinality(parts_dimensions_sql)=0 THEN '' ELSE ' GROUP BY '||array_to_string(parts_dimensions_sql,', ') END,
        array_to_string(nonzero_sql,' OR '));

    out_bindings := jsonb_build_object(
        'at', in_at::text, 'recorder', in_at_recorder::text, 'filter', filter_bindings
    );
    IF in_bind_name IS NOT NULL THEN
        out_bindings := jsonb_build_object(in_bind_name, out_bindings);
    END IF;
END;
$$ LANGUAGE plpgsql;
REVOKE ALL ON FUNCTION a_register_balance_relational_plan(text, timestamp without time zone, uuid, boolean, jsonb, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION a_register_balance_relational_plan(text, timestamp without time zone, uuid, boolean, jsonb, text) TO CURRENT_USER;

DROP PROCEDURE IF EXISTS a_call_read_register_balance CASCADE;
DROP PROCEDURE IF EXISTS a_call_read_register_balance_boundary CASCADE;
CREATE PROCEDURE a_call_read_register_balance_boundary(
    IN ctx a_ctx,
    INOUT result a_result,
    IN in_at timestamp without time zone,
    IN in_at_recorder uuid,
    IN in_inclusive boolean,
    IN in_filter jsonb,
    INOUT data anyarray
) AS
$$
DECLARE
    balance_type record;
    plan_sql text;
    bind_values jsonb;
    statement text;
    encoded_data text;
BEGIN
    IF result.failed THEN RETURN; END IF;
    SELECT tm.* INTO balance_type
    FROM pg_type array_type
    JOIN pg_type element_type ON element_type.oid = array_type.typelem
    JOIN a_type_map tm ON tm.class_oid = element_type.typrelid
    WHERE array_type.oid = pg_typeof(data)::oid
      AND tm.t_typ = 't'
      AND tm.id ~ '^5[0-9a-f]{4}$'
      AND tm.typ = 'md_accumulation_register';
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Typed balance read expects an array of a published $balance composite';
    END IF;
    IF data IS NULL OR coalesce(cardinality(data), 0) <> 0 THEN
        RAISE EXCEPTION 'Balance output must be a non-null empty typed array';
    END IF;
    SELECT plan.out_sql, plan.out_bindings INTO plan_sql, bind_values
      FROM a_register_balance_relational_plan(
          balance_type.id, in_at, in_at_recorder, in_inclusive, in_filter, NULL::text
      ) AS plan;
    statement := format(
        'SELECT coalesce(array_agg(aggregated.record_value ORDER BY aggregated.record_value), ARRAY[]::%1$I.%2$I[]) '
        'FROM (%3$s) AS aggregated',
        current_schema(), balance_type.type_name, plan_sql
    );
    SELECT a_execute_rls_register_array_query(
        statement, current_schema(), bind_values
    ) INTO encoded_data;
    EXECUTE format('SELECT $1::%I.%I[]', current_schema(), balance_type.type_name)
        INTO data USING encoded_data;
EXCEPTION WHEN others THEN
    CALL a_log_debug(result.msg, ctx.is_debug, 'SQL Error:' || SQLSTATE || '-' || SQLERRM);
    CALL a_log_error(result.msg, result.failed, SQLERRM);
END;
$$ LANGUAGE plpgsql;

-- The original Date/explicit-flag signature retains its historical meaning.
-- Both callers now execute the same relational plan and boundary predicate.
CREATE PROCEDURE a_call_read_register_balance(
    IN ctx a_ctx,
    INOUT result a_result,
    IN in_at timestamp without time zone,
    IN in_inclusive boolean,
    IN in_filter jsonb,
    INOUT data anyarray
) AS
$$
BEGIN
    CALL a_call_read_register_balance_boundary(
        ctx, result, in_at, NULL::uuid, in_inclusive, in_filter, data
    );
END;
$$ LANGUAGE plpgsql;

-- Closed, typed admission for one virtual register source. This is shared by
-- trusted server callers and the Dynamic View source compiler; the returned
-- SELECT reads only authoritative register rows under r1_runtime.
CREATE OR REPLACE FUNCTION a_register_source_filter_from_q_filter(
    in_source_type_id text, in_filter jsonb
) RETURNS jsonb AS
$$
DECLARE
    filter_row jsonb;
    filter_item jsonb;
    field_path jsonb;
    criterion_field_id text;
    field record;
    field_type record;
    literal jsonb;
    comparison integer;
    members jsonb;
    raw_literals jsonb;
    required_family integer;
    result jsonb := '{}'::jsonb;
BEGIN
    PERFORM a_list_object(in_filter, ARRAY['1','2','3','5']);
    IF jsonb_typeof(coalesce(in_filter -> '5', '[]'::jsonb)) IS DISTINCT FROM 'array'
       OR jsonb_array_length(coalesce(in_filter -> '5', '[]'::jsonb)) > 16 THEN
        RAISE EXCEPTION 'Register source filter needs at most 16 direct predicates';
    END IF;
    FOR filter_row IN SELECT value FROM jsonb_array_elements(coalesce(in_filter -> '5', '[]'::jsonb)) LOOP
        PERFORM a_list_object(filter_row, ARRAY['1']);
        filter_item := filter_row -> '1';
        PERFORM a_list_object(filter_item, ARRAY['1','2','3','4','5','6','7','8','9']);
        IF filter_item -> '4' IS DISTINCT FROM 'true'::jsonb THEN
            RAISE EXCEPTION 'Register source filter requires enabled direct predicates';
        END IF;
        comparison := a_list_enum(filter_item -> '1', -1186, ARRAY[4,11,19]);
        PERFORM a_list_object(filter_item -> '8', ARRAY['1']);
        field_path := filter_item -> '8' -> '1';
        IF jsonb_typeof(field_path) IS DISTINCT FROM 'array' OR jsonb_array_length(field_path) <> 1
           OR jsonb_typeof(field_path -> 0) IS DISTINCT FROM 'number' THEN
            RAISE EXCEPTION 'Register source criterion needs a direct field path';
        END IF;
        criterion_field_id := field_path ->> 0;
        SELECT * INTO field FROM a_type_field_map
         WHERE owner_id = in_source_type_id AND field_id = criterion_field_id AND field_typ IN ('d','i');
        IF NOT FOUND THEN RAISE EXCEPTION 'Register source criterion field is unpublished or unsupported'; END IF;
        IF result ? criterion_field_id THEN RAISE EXCEPTION 'Duplicate register source criterion field'; END IF;
        SELECT * INTO field_type FROM a_type_map WHERE id = field.field_type_id;
        required_family := CASE WHEN field_type.t_typ IN ('f','u') THEN 0 WHEN field_type.typ='md_boolean' THEN 1
            WHEN field_type.typ='md_number' THEN 2 WHEN field_type.typ='md_string' THEN 3 WHEN field_type.typ::text IN ('md_temporal','md_shared_scalar') THEN 4 END;
        IF comparison=19 THEN
            PERFORM a_list_object(filter_item->'9',ARRAY['1']);
            raw_literals:=jsonb_build_array(filter_item->'9'->'1');
        ELSE
            PERFORM a_list_object(filter_item->'9',ARRAY['3']);
            raw_literals:=coalesce(filter_item->'9'->'3','[]');
            IF jsonb_typeof(raw_literals) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Register membership filter needs a list'; END IF;
        END IF;
        members:='[]';
        FOR literal IN SELECT value FROM jsonb_array_elements(raw_literals) LOOP
            IF required_family IS NULL OR jsonb_typeof(literal) IS DISTINCT FROM 'array' OR jsonb_array_length(literal)<>2
               OR literal->0 IS DISTINCT FROM to_jsonb(required_family) OR
               (CASE required_family WHEN 1 THEN literal->1 NOT IN ('true','false','1','0')
                    WHEN 2 THEN jsonb_typeof(literal->1) NOT IN ('string','number') ELSE jsonb_typeof(literal->1)<>'string' END) THEN
                RAISE EXCEPTION 'Register source criterion needs a typed scalar value matching its field';
            END IF;
            members:=members||jsonb_build_array(CASE WHEN required_family=1 THEN to_jsonb(literal->1 IN ('true','1')) ELSE literal->1 END);
        END LOOP;
        result:=jsonb_set(result,ARRAY[criterion_field_id],CASE WHEN comparison=19 THEN members->0
            ELSE jsonb_build_object('members',members,'negated',comparison=11) END);
    END LOOP;
    RETURN result;
END;
$$ LANGUAGE plpgsql;
REVOKE ALL ON FUNCTION a_register_source_filter_from_q_filter(text, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION a_register_source_filter_from_q_filter(text, jsonb) TO CURRENT_USER;

DROP FUNCTION IF EXISTS a_register_virtual_source_plan(text, text, jsonb, text) CASCADE;
CREATE FUNCTION a_register_virtual_source_plan(
    in_result_type_id text,
    in_operation text,
    in_parameters jsonb,
    in_bind_name text,
    OUT out_sql text,
    OUT out_bindings jsonb,
    OUT out_result_type_id text
) AS
$$
DECLARE
    source_type_id text;
    parameter_name text;
    boundary_name text;
    boundary_input jsonb;
    boundary_period timestamp without time zone;
    boundary_recorder uuid;
    boundary_inclusive boolean;
    at_period timestamp without time zone;
    at_recorder uuid;
    at_inclusive boolean;
    begin_period timestamp without time zone;
    begin_recorder uuid;
    begin_inclusive boolean;
    end_period timestamp without time zone;
    end_recorder uuid;
    end_inclusive boolean;
    source_filter jsonb;
    periodicity text;
BEGIN
    IF jsonb_typeof(in_parameters) IS DISTINCT FROM 'object' THEN
        RAISE EXCEPTION 'Virtual register source parameters must be an object';
    END IF;
    IF in_operation NOT IN ('balance', 'turnovers', 'slice_last', 'slice_first') OR in_operation IS NULL THEN
        RAISE EXCEPTION 'Unknown virtual register source operation';
    END IF;
    IF in_bind_name IS NULL OR in_bind_name !~ '^[a-z][a-z0-9_]{0,31}$' THEN
        RAISE EXCEPTION 'Virtual register source requires a distinct binding name';
    END IF;
    FOR parameter_name IN SELECT key FROM jsonb_object_keys(in_parameters) AS names(key) LOOP
        IF parameter_name <> ALL(CASE in_operation
            WHEN 'turnovers' THEN ARRAY['begin', 'end', 'periodicity', 'filter']
            ELSE ARRAY['at', 'filter'] END) THEN
            RAISE EXCEPTION 'Unknown virtual register source parameter %', parameter_name;
        END IF;
    END LOOP;
    source_type_id := CASE in_operation
        WHEN 'balance' THEN '1' || right(in_result_type_id, 4)
        WHEN 'turnovers' THEN '1' || right(in_result_type_id, 4)
        ELSE in_result_type_id END;
    IF in_result_type_id IS NULL OR in_result_type_id !~ '^[156][0-9a-f]{4}$'
       OR (in_operation = 'balance' AND left(in_result_type_id, 1) <> '5')
       OR (in_operation = 'turnovers' AND left(in_result_type_id, 1) <> '6')
       OR (in_operation IN ('slice_last', 'slice_first') AND left(in_result_type_id, 1) <> '1')
       OR NOT EXISTS (SELECT 1 FROM a_type_map WHERE id = source_type_id AND t_typ = 't') THEN
        RAISE EXCEPTION 'Virtual register result and source types do not match';
    END IF;
    source_filter := coalesce(in_parameters -> 'filter', '{}'::jsonb);
    IF jsonb_typeof(source_filter) IS DISTINCT FROM 'object' THEN
        RAISE EXCEPTION 'Virtual register source filter must be an object';
    END IF;
    FOREACH boundary_name IN ARRAY CASE in_operation
        WHEN 'turnovers' THEN ARRAY['begin', 'end'] ELSE ARRAY['at'] END LOOP
        IF NOT in_parameters ? boundary_name THEN CONTINUE; END IF;
        boundary_input := in_parameters -> boundary_name;
        IF jsonb_typeof(boundary_input) IS DISTINCT FROM 'object'
           OR (SELECT count(*) FROM jsonb_object_keys(boundary_input)) <> 2
           OR jsonb_typeof(boundary_input -> 'kind') IS DISTINCT FROM 'string'
           OR NOT boundary_input ? 'value' THEN
            RAISE EXCEPTION 'Virtual register boundary % needs kind and value', boundary_name;
        END IF;
        SELECT decoded.out_period, decoded.out_recorder, decoded.out_inclusive
          INTO boundary_period, boundary_recorder, boundary_inclusive
          FROM a_register_decode_query_boundary(
              source_type_id, CASE WHEN in_operation IN ('slice_last', 'slice_first') THEN 'slice' ELSE in_operation END,
              boundary_input ->> 'kind', boundary_input -> 'value'
          ) AS decoded;
        IF boundary_name = 'at' THEN
            at_period := boundary_period;
            at_recorder := boundary_recorder;
            at_inclusive := boundary_inclusive;
        ELSIF boundary_name = 'begin' THEN
            begin_period := boundary_period;
            begin_recorder := boundary_recorder;
            begin_inclusive := boundary_inclusive;
        ELSE
            end_period := boundary_period;
            end_recorder := boundary_recorder;
            end_inclusive := boundary_inclusive;
        END IF;
    END LOOP;
    IF in_operation = 'balance' THEN
        SELECT plan.out_sql, plan.out_bindings INTO out_sql, out_bindings
          FROM a_register_balance_relational_plan(
              in_result_type_id, at_period, at_recorder, at_inclusive, source_filter, in_bind_name
          ) AS plan;
    ELSIF in_operation = 'turnovers' THEN
        periodicity := coalesce(in_parameters ->> 'periodicity', 'none');
        IF in_parameters ? 'periodicity' AND jsonb_typeof(in_parameters -> 'periodicity') IS DISTINCT FROM 'string' THEN
            RAISE EXCEPTION 'Turnover periodicity must be a string';
        END IF;
        SELECT plan.out_sql, plan.out_bindings INTO out_sql, out_bindings
          FROM a_register_turnovers_relational_plan(
              in_result_type_id, begin_period, begin_recorder, end_period, end_recorder,
              begin_inclusive, end_inclusive, periodicity, source_filter, in_bind_name
          ) AS plan;
    ELSE
        SELECT plan.out_sql, plan.out_bindings INTO out_sql, out_bindings
          FROM a_register_slice_relational_plan(
              in_result_type_id, CASE WHEN in_operation = 'slice_last' THEN 'last' ELSE 'first' END,
              at_period, at_recorder, NULL::bigint, at_inclusive, source_filter, in_bind_name
          ) AS plan;
    END IF;
    out_result_type_id := in_result_type_id;
END;
$$ LANGUAGE plpgsql;
REVOKE ALL ON FUNCTION a_register_virtual_source_plan(text, text, jsonb, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION a_register_virtual_source_plan(text, text, jsonb, text) TO CURRENT_USER;

-- Compose two independently bound register sources without transferring either
-- source result to the caller. The right side must be unique on its complete
-- dimension key; the left result remains the identity of every joined row.
DROP FUNCTION IF EXISTS a_register_virtual_join_plan(text, text, jsonb, text, text, jsonb, text, text[], text[]) CASCADE;
CREATE FUNCTION a_register_virtual_join_plan(
    in_left_result_type_id text,
    in_left_operation text,
    in_left_parameters jsonb,
    in_right_result_type_id text,
    in_right_operation text,
    in_right_parameters jsonb,
    in_join_kind text,
    in_left_fields text[],
    in_right_fields text[],
    OUT out_sql text,
    OUT out_bindings jsonb,
    OUT out_left_result_type_id text,
    OUT out_right_result_type_id text
) AS
$$
DECLARE
    left_plan record;
    right_plan record;
    left_source_type_id text;
    right_source_type_id text;
    dimension_names text[];
    right_dim_name text;
    field_index integer;
    left_field record;
    right_field record;
    join_conditions text[] := '{}';
    effective_left_params jsonb := in_left_parameters;
    effective_right_params jsonb := in_right_parameters;
    left_filter jsonb;
    right_filter jsonb;
    can_propagate_filters boolean;
    left_filter_changed boolean := false;
    right_filter_changed boolean := false;
BEGIN
    IF in_join_kind NOT IN ('inner', 'left') OR in_join_kind IS NULL THEN
        RAISE EXCEPTION 'Register source JOIN kind must be inner or left';
    END IF;
    IF in_right_operation NOT IN ('balance', 'slice_last', 'slice_first') OR in_right_operation IS NULL THEN
        RAISE EXCEPTION 'The right register source must have a dimension-only unique key';
    END IF;
    IF in_left_fields IS NULL OR in_right_fields IS NULL
       OR cardinality(in_left_fields) IS DISTINCT FROM cardinality(in_right_fields)
       OR array_position(in_left_fields, NULL) IS NOT NULL
       OR array_position(in_right_fields, NULL) IS NOT NULL
       OR (SELECT count(DISTINCT name) FROM unnest(in_right_fields) AS names(name))
          <> cardinality(in_right_fields) THEN
        RAISE EXCEPTION 'Register source JOIN field pairs are invalid';
    END IF;
    can_propagate_filters := jsonb_typeof(effective_left_params) = 'object'
        AND jsonb_typeof(effective_right_params) = 'object'
        AND coalesce(jsonb_typeof(effective_left_params -> 'filter'), 'object') = 'object'
        AND coalesce(jsonb_typeof(effective_right_params -> 'filter'), 'object') = 'object';
    IF can_propagate_filters THEN
        left_filter := coalesce(effective_left_params -> 'filter', '{}'::jsonb);
        right_filter := coalesce(effective_right_params -> 'filter', '{}'::jsonb);
    END IF;
    left_source_type_id := CASE in_left_operation
        WHEN 'balance' THEN '1' || right(in_left_result_type_id, 4)
        WHEN 'turnovers' THEN '1' || right(in_left_result_type_id, 4)
        ELSE in_left_result_type_id END;
    right_source_type_id := CASE in_right_operation
        WHEN 'balance' THEN '1' || right(in_right_result_type_id, 4)
        ELSE in_right_result_type_id END;
    SELECT array_agg(field.field_name ORDER BY field.attnum)
      INTO dimension_names
      FROM a_type_field_map field
     WHERE field.owner_id = in_right_result_type_id AND field.field_typ = 'd';
    dimension_names := coalesce(dimension_names, '{}'::text[]);
    IF cardinality(in_right_fields) <> cardinality(dimension_names)
       OR EXISTS (
           SELECT 1 FROM unnest(dimension_names) AS dimensions(name)
           WHERE dimensions.name <> ALL(in_right_fields)
       ) THEN
        RAISE EXCEPTION 'Register source JOIN must use the complete right dimension key';
    END IF;
    -- Preserve the right register's physical leading dimension order. Emit plain
    -- equality when both sides guarantee NOT NULL; use hash/merge-joinable
    -- single-element array equality for nullable dimensions to keep NULL = NULL
    -- and composite-null semantics without O(N*M) IS NOT DISTINCT FROM loops.
    FOREACH right_dim_name IN ARRAY dimension_names LOOP
        field_index := array_position(in_right_fields, right_dim_name);
        SELECT field.field_id, field.field_name, field.field_type_id, field.field_type_t_typ,
               (SELECT count(*) > 0 AND bool_and(a.attnotnull)
                  FROM a_type_map tm
                  JOIN pg_attribute a ON a.attrelid = tm.class_oid
                   AND a.attname = field.field_name AND a.attnum > 0 AND NOT a.attisdropped
                 WHERE tm.id IN (
                     in_left_result_type_id, left_source_type_id,
                     CASE in_left_operation
                         WHEN 'slice_first' THEN '3' || right(left_source_type_id, 4)
                         WHEN 'slice_last' THEN '4' || right(left_source_type_id, 4)
                         ELSE left_source_type_id END
                 )
                   AND tm.t_typ = 't') AS is_not_null
          INTO left_field
          FROM a_type_field_map field
         WHERE field.owner_id = in_left_result_type_id
           AND field.field_name = in_left_fields[field_index]
           AND field.field_typ = 'd';
        SELECT field.field_id, field.field_name, field.field_type_id, field.field_type_t_typ,
               (SELECT count(*) > 0 AND bool_and(a.attnotnull)
                  FROM a_type_map tm
                  JOIN pg_attribute a ON a.attrelid = tm.class_oid
                   AND a.attname = field.field_name AND a.attnum > 0 AND NOT a.attisdropped
                 WHERE tm.id IN (
                     in_right_result_type_id, right_source_type_id,
                     CASE in_right_operation
                         WHEN 'slice_first' THEN '3' || right(right_source_type_id, 4)
                         WHEN 'slice_last' THEN '4' || right(right_source_type_id, 4)
                         ELSE right_source_type_id END
                 )
                   AND tm.t_typ = 't') AS is_not_null,
               (SELECT pt.typarray <> 0
                  FROM a_type_map tm
                  JOIN pg_attribute a ON a.attrelid = tm.class_oid
                   AND a.attname = field.field_name AND a.attnum > 0 AND NOT a.attisdropped
                  JOIN pg_type pt ON pt.oid = a.atttypid
                 WHERE tm.id = in_right_result_type_id AND tm.t_typ = 't') AS supports_array_eq
          INTO right_field
          FROM a_type_field_map field
         WHERE field.owner_id = in_right_result_type_id
           AND field.field_name = in_right_fields[field_index]
           AND field.field_typ = 'd';
        IF left_field.field_name IS NULL OR right_field.field_name IS NULL
           OR left_field.field_type_id IS DISTINCT FROM right_field.field_type_id
           OR left_field.field_type_t_typ IS DISTINCT FROM right_field.field_type_t_typ THEN
            RAISE EXCEPTION 'Register source JOIN fields must be published dimensions of identical type';
        END IF;
        IF can_propagate_filters THEN
            -- Propagate selective join-key dimension filters so the right source
            -- can use its PK/key index instead of scanning all totals on LEFT/INNER JOIN.
            IF left_filter ? left_field.field_id AND NOT (right_filter ? right_field.field_id) THEN
                right_filter := jsonb_set(right_filter, ARRAY[right_field.field_id], left_filter -> left_field.field_id, true);
                right_filter_changed := true;
            END IF;
            IF in_join_kind = 'inner' AND right_filter ? right_field.field_id AND NOT (left_filter ? left_field.field_id) THEN
                left_filter := jsonb_set(left_filter, ARRAY[left_field.field_id], right_filter -> right_field.field_id, true);
                left_filter_changed := true;
            END IF;
        END IF;
        IF coalesce(left_field.is_not_null, false) AND coalesce(right_field.is_not_null, false) THEN
            join_conditions := join_conditions || format(
                '(left_source.record_value).%1$I = (right_source.record_value).%2$I',
                left_field.field_name, right_field.field_name
            );
        ELSIF coalesce(right_field.supports_array_eq, false) THEN
            join_conditions := join_conditions || format(
                'ARRAY[(left_source.record_value).%1$I] = ARRAY[(right_source.record_value).%2$I]',
                left_field.field_name, right_field.field_name
            );
        ELSE
            join_conditions := join_conditions || format(
                '(left_source.record_value).%1$I IS NOT DISTINCT FROM (right_source.record_value).%2$I',
                left_field.field_name, right_field.field_name
            );
        END IF;
    END LOOP;
    IF left_filter_changed THEN
        effective_left_params := jsonb_set(effective_left_params, ARRAY['filter'], left_filter, true);
    END IF;
    IF right_filter_changed THEN
        effective_right_params := jsonb_set(effective_right_params, ARRAY['filter'], right_filter, true);
    END IF;
    SELECT plan.* INTO left_plan FROM a_register_virtual_source_plan(
        in_left_result_type_id, in_left_operation, effective_left_params, 'source_left'
    ) AS plan;
    SELECT plan.* INTO right_plan FROM a_register_virtual_source_plan(
        in_right_result_type_id, in_right_operation, effective_right_params, 'source_right'
    ) AS plan;
    out_sql := format(
        'SELECT left_source.record_value AS left_value, right_source.record_value AS right_value '
        'FROM (%s) AS left_source %s JOIN (%s) AS right_source ON %s',
        left_plan.out_sql, CASE WHEN in_join_kind = 'left' THEN 'LEFT' ELSE 'INNER' END,
        right_plan.out_sql, CASE WHEN cardinality(join_conditions) = 0 THEN 'true'
            ELSE array_to_string(join_conditions, ' AND ') END
    );
    out_bindings := left_plan.out_bindings || right_plan.out_bindings;
    out_left_result_type_id := left_plan.out_result_type_id;
    out_right_result_type_id := right_plan.out_result_type_id;
END;
$$ LANGUAGE plpgsql;
REVOKE ALL ON FUNCTION a_register_virtual_join_plan(text, text, jsonb, text, text, jsonb, text, text[], text[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION a_register_virtual_join_plan(text, text, jsonb, text, text, jsonb, text, text[], text[]) TO CURRENT_USER;
