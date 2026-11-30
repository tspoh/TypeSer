-- Search owns its request state independently of ordinary filter settings.
-- Tokens deliberately retain punctuation; default PostgreSQL linguistic parsing
-- would split article codes differently from the documented list-search rules.
CREATE OR REPLACE FUNCTION a_search_vector(in_text text) RETURNS tsvector AS $$
    SELECT array_to_tsvector(ARRAY(SELECT DISTINCT word FROM unnest(string_to_array(
        upper(coalesce(in_text, '') COLLATE a_list_text), ' ')) words(word) WHERE word <> ''))
$$ LANGUAGE sql IMMUTABLE PARALLEL SAFE;

CREATE OR REPLACE FUNCTION a_search_prefix(in_text text) RETURNS tsquery AS $$
    SELECT ('''' || replace(replace(upper(in_text COLLATE a_list_text), chr(92), chr(92)||chr(92)), '''', '''''') || ''':*')::tsquery
$$ LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE;

CREATE OR REPLACE PROCEDURE a_list_search_field(
    in_context jsonb, in_field jsonb, in_value jsonb, in_method integer,
    in_quick boolean, in_depth integer, INOUT io_plan jsonb, OUT out_sql text
) AS $$
DECLARE
    value_plan jsonb := a_list_value(in_field);
    literal_plan jsonb;
    text_value text := in_value ->> 1;
    text_literal text;
    clauses text[] := '{}';
    reference_type record;
    target record;
    dependency record;
    reference_expr text;
    reference_type_id text;
    joined_alias text;
    dependency_field jsonb;
    dependency_sql text;
    target_clauses text[];
    number_value numeric;
    day_value date;
    temporal_kind integer;
    native_time boolean;
BEGIN
    IF in_depth > 8 THEN RAISE EXCEPTION 'Reference search dependencies exceed eight levels or contain a cycle'; END IF;
    IF jsonb_typeof(in_value) IS DISTINCT FROM 'array' OR jsonb_array_length(in_value) <> 2 THEN
        RAISE EXCEPTION 'Search value must use the typed scalar/reference codec';
    END IF;
    IF in_value -> 0 <> '3'::jsonb THEN
        IF NOT in_quick AND in_method <> 3 THEN RAISE EXCEPTION 'Non-text search values require exact matching'; END IF;
        literal_plan := a_list_literal(value_plan, in_value);
        IF in_value -> 0 = '4'::jsonb THEN
            temporal_kind := coalesce((in_field ->> 'search_kind')::integer, 0);
            IF temporal_kind NOT BETWEEN 0 AND 6 THEN RAISE EXCEPTION 'Invalid search temporal kind'; END IF;
            SELECT coalesce(bool_or(translate(lower(pg_get_constraintdef(c.oid)), '()', '') LIKE '%value::date%0001-01-01%'), false)
              INTO native_time FROM a_type_map tm LEFT JOIN pg_constraint c ON c.contypid = tm.type_oid
             WHERE tm.id = CASE WHEN (value_plan ->> 'native')::boolean THEN in_field ->> 'type'
                 ELSE (SELECT field_type_id FROM a_type_field_map WHERE owner_id = in_field ->> 'type' AND field_id = 't') END;
            IF native_time <> (temporal_kind = 1) THEN RAISE EXCEPTION 'Search temporal kind is incompatible with the field'; END IF;
            out_sql := CASE WHEN temporal_kind = 1
                THEN format('(%s)::time = (%s)::time', value_plan ->> 't', literal_plan ->> 't')
                ELSE format('(%s)::date = (%s)::date', value_plan ->> 't', literal_plan ->> 't') END;
        ELSIF in_quick AND in_value -> 0 = '2'::jsonb AND (in_value ->> 1)::numeric = trunc((in_value ->> 1)::numeric) THEN
            out_sql := format('trunc((%s)::numeric) = (%s)::numeric', value_plan ->> 'n', literal_plan ->> 'n');
        ELSE
            out_sql := a_list_compare(value_plan, literal_plan, '=');
        END IF;
        RETURN;
    END IF;
    IF jsonb_typeof(in_value -> 1) IS DISTINCT FROM 'string' OR char_length(text_value) > 1000 THEN
        RAISE EXCEPTION 'Search text must be a string of at most 1000 characters';
    END IF;
    text_literal := a_list_text_expr(quote_literal(text_value));
    IF value_plan ? 's' THEN
        IF in_method = 3 THEN
            clauses := clauses || format('(%s = %s)', value_plan ->> 's', text_literal);
        ELSIF in_method = 1 THEN
            -- The native prefix operator is indexable and treats punctuation
            -- literally; wrapping the indexed expression in left() is not.
            clauses := clauses || format('(%s ^@ %s)', value_plan ->> 's', text_literal);
        ELSIF in_quick AND coalesce((in_context ->> 'full_text')::boolean, false) AND text_value <> '' THEN
            clauses := clauses || format('(%I.a_search_vector(%s) @@ %I.a_search_prefix(%L))',
                current_schema(), value_plan ->> 's', current_schema(), text_value);
        ELSE
            clauses := clauses || format('(strpos(%s, %s) > 0)', value_plan ->> 's', text_literal);
        END IF;
    END IF;
    -- Text entered against a reference is interpreted using each dependency's
    -- native family. A direct advanced number/date/Boolean condition is typed.
    IF (in_quick OR in_depth > 0) AND NOT coalesce((in_field ->> 'typed_quick')::boolean, false) THEN
        IF value_plan ? 'n' AND text_value ~ '^[+-]?[0-9]+([.][0-9]+)?$' THEN
            number_value := text_value::numeric;
            clauses := clauses || CASE WHEN in_quick AND number_value = trunc(number_value)
                THEN format('(trunc((%s)::numeric) = %L::numeric)', value_plan ->> 'n', number_value)
                ELSE format('((%s)::numeric = %L::numeric)', value_plan ->> 'n', number_value) END;
        END IF;
        IF value_plan ? 'b' AND lower(text_value) IN ('true','false','yes','no') THEN
            clauses := clauses || format('((%s)::boolean = %L::boolean)', value_plan ->> 'b', lower(text_value) IN ('true','yes'));
        END IF;
        IF value_plan ? 't' AND text_value ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN
            BEGIN
                day_value := text_value::date;
                clauses := clauses || format('((%s)::date = %L::date)', value_plan ->> 't', day_value);
            EXCEPTION WHEN datetime_field_overflow OR invalid_datetime_format THEN NULL;
            END;
        END IF;
    ELSIF NOT value_plan ? 's' AND NOT value_plan ? 'r' THEN
        RAISE EXCEPTION 'Advanced search value is incompatible with the selected field';
    END IF;
    IF value_plan ? 'r' THEN
        reference_expr := value_plan ->> 'r';
        SELECT * INTO reference_type FROM a_type_map WHERE id = in_field ->> 'type';
        IF reference_type.t_typ = 'c' THEN
            SELECT field_type_id INTO reference_type_id FROM a_type_field_map WHERE owner_id = reference_type.id AND field_id = 'r';
            SELECT * INTO reference_type FROM a_type_map WHERE id = reference_type_id;
        END IF;
        FOR target IN SELECT * FROM a_type_map WHERE id = ANY(reference_type.reference_type_ids)
            AND (in_context ->> 'site')::uuid = ANY(sites) ORDER BY id LOOP
            CALL a_list_join(in_context, reference_expr, target.id, io_plan, joined_alias);
            target_clauses := '{}';
            FOR dependency IN SELECT * FROM a_type_field_map fm WHERE fm.owner_id = target.id AND fm.field_id <> '-1'
                AND coalesce(fm.included_in_search_representation, fm.included_in_representation,
                    fm.owner_typ = 'md_catalog' AND fm.field_name = 'description$' OR
                    fm.owner_typ = 'md_document' AND fm.field_name IN ('code$','date$')) ORDER BY fm.attnum LOOP
                CALL a_list_table_path(in_context, target.id, joined_alias, jsonb_build_array(dependency.field_id::integer), io_plan, dependency_field);
                CALL a_list_search_field(in_context, dependency_field, in_value, in_method, in_quick, in_depth + 1, io_plan, dependency_sql);
                target_clauses := target_clauses || dependency_sql;
            END LOOP;
            IF cardinality(target_clauses) > 0 THEN
                clauses := clauses || format('(right((%s)::text, 4) = %L AND (%s))',
                    reference_expr, right(target.id, 4), array_to_string(target_clauses, ' OR '));
            END IF;
        END LOOP;
    END IF;
    out_sql := '(' || coalesce(array_to_string(clauses, ' OR '), 'false') || ')';
    IF cardinality(clauses) = 0 THEN out_sql := 'false'; END IF;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE PROCEDURE a_list_compile_search(
    in_context jsonb, in_search jsonb, INOUT io_plan jsonb, OUT out_sql text
) AS $$
DECLARE
    quick_text text;
    terms text[];
    term text;
    field jsonb;
    condition jsonb;
    expression text;
    method integer;
    clauses text[] := '{}';
    seen text[] := '{}';
    conditions jsonb := coalesce(in_search -> '3', '[]');
BEGIN
    PERFORM a_list_object(in_search, ARRAY['1','2','3','4','5']);
    IF in_search ? '2' AND jsonb_typeof(in_search -> '2') <> 'string' THEN RAISE EXCEPTION 'Quick search must be text'; END IF;
    quick_text := coalesce(in_search ->> '2', '');
    IF char_length(quick_text) > 1000 THEN RAISE EXCEPTION 'Search exceeds 1000 characters'; END IF;
    terms := ARRAY(SELECT word FROM unnest(string_to_array(quick_text, ' ')) words(word) WHERE word <> '');
    IF cardinality(terms) > 20 THEN RAISE EXCEPTION 'Search exceeds 20 words'; END IF;
    IF in_search ? '1' THEN
        PERFORM a_list_object(in_search -> '1', ARRAY['1','2','3']);
        CALL a_list_resolve_path(in_context, a_list_settings_field_path(in_search -> '1'), io_plan, field);
    END IF;
    IF cardinality(terms) > 0 THEN
        IF field IS NULL THEN RAISE EXCEPTION 'Quick search requires a selected field'; END IF;
        IF in_search ? '4' THEN
            IF in_search ? '5' AND (in_search -> '4' -> 0) IS DISTINCT FROM '4'::jsonb THEN RAISE EXCEPTION 'Temporal kind requires a temporal operand'; END IF;
            IF in_search ? '5' AND (jsonb_typeof(in_search -> '5') <> 'number' OR (in_search ->> '5') !~ '^[0-6]$') THEN RAISE EXCEPTION 'Invalid search temporal kind'; END IF;
            IF coalesce((in_context ->> 'full_text')::boolean, false) AND in_search -> '4' -> 0 = '3'::jsonb THEN
                FOREACH term IN ARRAY terms LOOP
                    CALL a_list_search_field(in_context, field || jsonb_build_object('typed_quick', true), jsonb_build_array(3, term), 2, true, 0, io_plan, expression);
                    clauses := clauses || expression;
                END LOOP;
            ELSE
                CALL a_list_search_field(in_context, field || jsonb_build_object('typed_quick', true, 'search_kind', coalesce(in_search -> '5', '0'::jsonb)), in_search -> '4', 1, true, 0, io_plan, expression);
                clauses := clauses || expression;
            END IF;
        ELSIF coalesce((in_context ->> 'full_text')::boolean, false) THEN
            FOREACH term IN ARRAY terms LOOP
                CALL a_list_search_field(in_context, field, jsonb_build_array(3, term), 2, true, 0, io_plan, expression);
                clauses := clauses || expression;
            END LOOP;
        ELSE
            -- A phrase is one literal prefix. Applying every word as a prefix
            -- of the same field would make e.g. "Paging item 0001" impossible.
            CALL a_list_search_field(in_context, field, jsonb_build_array(3, btrim(quick_text)), 1, true, 0, io_plan, expression);
            clauses := clauses || expression;
        END IF;
    ELSIF in_search ? '4' OR in_search ? '5' THEN
        RAISE EXCEPTION 'A typed quick operand requires nonempty quick text';
    END IF;
    IF jsonb_typeof(conditions) <> 'array' OR jsonb_array_length(conditions) > 32 THEN RAISE EXCEPTION 'Search requires at most 32 column conditions'; END IF;
    FOR condition IN SELECT value FROM jsonb_array_elements(conditions) LOOP
        PERFORM a_list_object(condition, ARRAY['1','2','3','4']);
        PERFORM a_list_object(condition -> '1', ARRAY['1','2','3']);
        IF NOT condition ? '3' THEN RAISE EXCEPTION 'Search condition requires a typed value'; END IF;
        IF (condition -> '1' -> '1')::text = ANY(seen) THEN RAISE EXCEPTION 'Duplicate search field'; END IF;
        seen := seen || (condition -> '1' -> '1')::text;
        method := a_list_enum(condition -> '2', -1406, ARRAY[1,2,3]);
        CALL a_list_resolve_path(in_context, a_list_settings_field_path(condition -> '1'), io_plan, field);
        IF condition ? '4' AND (condition -> '3' -> 0) IS DISTINCT FROM '4'::jsonb THEN RAISE EXCEPTION 'Temporal kind requires a temporal operand'; END IF;
        IF condition ? '4' AND (jsonb_typeof(condition -> '4') <> 'number' OR (condition ->> '4') !~ '^[0-6]$') THEN RAISE EXCEPTION 'Invalid search temporal kind'; END IF;
        CALL a_list_search_field(in_context, field || jsonb_build_object('search_kind', coalesce(condition -> '4', '0'::jsonb)), condition -> '3', method, false, 0, io_plan, expression);
        clauses := clauses || expression;
    END LOOP;
    out_sql := CASE WHEN cardinality(clauses) = 0 THEN 'true' ELSE array_to_string(clauses, ' AND ') END;
END;
$$ LANGUAGE plpgsql;
