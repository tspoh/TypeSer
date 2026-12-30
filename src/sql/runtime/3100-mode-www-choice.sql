-- Bounded reference choice uses the managed text/UUID index without a total count.
-- Valid only for one plain text field: its rank slot (__o0) is redundant with NULLS FIRST.
-- Compile one chooser restriction for suggestions, anchors and list windows.
-- The list keeps folders available for navigation when only items can be returned.
DROP FUNCTION IF EXISTS a_choice_hierarchy_predicate(text,jsonb,boolean);
CREATE OR REPLACE FUNCTION a_choice_hierarchy_plan(in_owner text, in_options jsonb, in_navigation boolean, OUT predicate text, OUT bindings jsonb)
RETURNS record LANGUAGE plpgsql STABLE AS $$
DECLARE
    table_name text;
    kind_name text;
    parent_name text;
    mode text := in_options ->> 'folders_and_items';
    excluded uuid;
    descendants uuid[];
BEGIN
    predicate := 'true';
    bindings := '{}'::jsonb;
    IF in_options IS NULL THEN RETURN; END IF;
    PERFORM a_list_object(in_options, ARRAY['folders_and_items','exclude_subtree']);
    IF in_options ? 'folders_and_items' AND (mode IS NULL OR mode NOT IN ('items','folders','folders_and_items')) THEN
        RAISE EXCEPTION 'Invalid folders_and_items choice mode';
    END IF;
    SELECT type_name INTO STRICT table_name FROM a_type_map WHERE id = in_owner AND pg_object_kind = 'table';
    SELECT field_name INTO kind_name FROM a_type_field_map WHERE owner_id = in_owner AND field_id = '-7';
    IF kind_name IS NOT NULL AND (mode = 'folders' OR mode = 'items' AND NOT in_navigation) THEN
        predicate := format('(r).%I = %L',kind_name,mode='folders');
    END IF;
    IF in_options ? 'exclude_subtree' THEN
        SELECT field_name INTO parent_name FROM a_type_field_map WHERE owner_id = in_owner AND field_id = '-6';
        excluded := (in_options ->> 'exclude_subtree')::uuid;
        IF parent_name IS NULL OR excluded IS NULL OR right(excluded::text,4) <> right(in_owner,4) OR
           excluded <= '00000000-0000-0000-0000-00000000ffff'::uuid THEN RAISE EXCEPTION 'Invalid excluded subtree'; END IF;
        IF NOT a_execute_rls_register_array_query(format('SELECT EXISTS(SELECT FROM %I.%I WHERE "ref$"=$1::uuid)',
            current_schema(),table_name),current_schema(),ARRAY[excluded::text])::boolean THEN
            RAISE EXCEPTION 'Excluded object is unavailable';
        END IF;
        -- Descendants are evaluated in the owner domain so a hidden intermediate folder
        -- cannot interrupt an exclusion. Only the final choice rows are returned under RLS.
        EXECUTE format('WITH RECURSIVE subtree(ref) AS (SELECT $1::uuid UNION
            SELECT child."ref$"::uuid FROM %I.%I child JOIN subtree parent ON child.%I = parent.ref %s)
            SELECT array_agg(ref) FROM subtree', current_schema(), table_name, parent_name,
            CASE WHEN mode='folders' AND kind_name IS NOT NULL THEN format('WHERE child.%I',kind_name) ELSE '' END)
            INTO descendants USING excluded;
        bindings := jsonb_build_object('excluded_subtree', descendants);
        predicate := format('(%s) AND (r)."ref$"::uuid NOT IN (SELECT id::uuid FROM jsonb_array_elements_text($2 -> ''excluded_subtree'') id)', predicate);
    END IF;
    RETURN;
END;
$$;

CREATE OR REPLACE FUNCTION a_choice_text_candidates(in_anchored boolean, in_before boolean) RETURNS text AS $$
DECLARE
    direction text := CASE WHEN in_before THEN 'DESC NULLS LAST' ELSE 'ASC NULLS FIRST' END;
    comparison text := CASE WHEN in_before THEN '<' ELSE '>' END;
    branches text;
BEGIN
    IF NOT in_anchored THEN
        RETURN 'SELECT b.* FROM base b ORDER BY __o1 ASC NULLS FIRST, __o2 ASC LIMIT 51';
    END IF;
    -- A tuple inequality cannot compare NULLs. Separate branches preserve exact
    -- ordering while keeping the non-NULL range as a direct B-tree seek.
    branches := format('(SELECT b.* FROM base b WHERE b.__o1 IS NOT NULL AND a.__o1 IS NOT NULL
        AND (b.__o1, b.__o2) %1$s (a.__o1, a.__o2)
        ORDER BY __o1 %2$s, __o2 %2$s LIMIT 51)', comparison, direction);
    IF in_before THEN
        RETURN branches || ' UNION ALL (SELECT b.* FROM base b WHERE b.__o1 IS NULL
            AND (a.__o1 IS NOT NULL OR b.__o2 < a.__o2)
            ORDER BY __o1 DESC NULLS LAST, __o2 DESC NULLS LAST LIMIT 51)';
    END IF;
    RETURN branches || ' UNION ALL (SELECT b.* FROM base b WHERE a.__o1 IS NULL
        AND b.__o1 IS NULL AND b.__o2 > a.__o2 ORDER BY __o1 ASC NULLS FIRST, __o2 ASC LIMIT 51)
        UNION ALL (SELECT b.* FROM base b WHERE a.__o1 IS NULL AND b.__o1 IS NOT NULL
        ORDER BY __o1 ASC NULLS FIRST, __o2 ASC LIMIT 51)';
END;
$$ LANGUAGE plpgsql STABLE;

-- The bounded provider consumes valid standard filters and preserves the rule that
-- custom parameters / unsupported source shapes do not constrain quick choice.
-- Every supplied value is still checked against its published descriptor.
CREATE OR REPLACE PROCEDURE a_choice_parameters(in_context jsonb, in_parameters jsonb,
    INOUT io_plan jsonb, OUT out_sql text) AS $$
DECLARE
    parameter jsonb;
    value jsonb;
    descriptor record;
    path_field record;
    field jsonb;
    lhs jsonb;
    rhs jsonb;
    walk_owner_id text;
    target_id text;
    type_id text;
    path_part jsonb;
    path_index integer;
    predicates text[] := '{}';
    members text[];
    applicable boolean;
    key text;
    keys text[] := '{}';
BEGIN
    out_sql := 'true';
    IF in_parameters IS NULL THEN RETURN; END IF;
    IF jsonb_typeof(in_parameters) <> 'array' OR jsonb_array_length(in_parameters) > 256 THEN
        RAISE EXCEPTION 'Invalid choice parameter collection';
    END IF;
    FOR parameter IN SELECT * FROM jsonb_array_elements(in_parameters) LOOP
        PERFORM a_list_object(parameter, ARRAY['name','type','target','path','list','values']);
        IF jsonb_typeof(parameter -> 'name') IS DISTINCT FROM 'string' OR btrim(parameter ->> 'name') = ''
            OR jsonb_typeof(parameter -> 'type') IS DISTINCT FROM 'number' OR (parameter ->> 'type') !~ '^-?[0-9]+$'
            OR jsonb_typeof(parameter -> 'list') IS DISTINCT FROM 'boolean'
            OR jsonb_typeof(parameter -> 'values') IS DISTINCT FROM 'array' THEN
            RAISE EXCEPTION 'Malformed choice parameter';
        END IF;
        IF jsonb_array_length(parameter -> 'values') > 256 OR
            (parameter -> 'list' = 'false'::jsonb AND jsonb_array_length(parameter -> 'values') <> 1) THEN
            RAISE EXCEPTION 'Invalid choice parameter values';
        END IF;
        type_id := a_www_type_suffix_from_code((parameter ->> 'type')::integer);
        IF (parameter ->> 'type')::integer NOT BETWEEN -32768 AND 65535 THEN RAISE EXCEPTION 'Invalid choice type identity'; END IF;
        SELECT * INTO descriptor FROM a_type_map WHERE id IN (type_id, '1' || type_id)
            AND (t_typ IN ('d','f','u') OR (t_typ = 'c' AND typ = 'md_scalar_ref_union')) ORDER BY length(id) LIMIT 1;
        IF NOT FOUND THEN RAISE EXCEPTION 'Unpublished choice parameter type'; END IF;
        type_id := descriptor.id;
        field := jsonb_build_object('expr', format('NULL::%I.%I', current_schema(), descriptor.type_name),
            'type', type_id, 'role', CASE descriptor.t_typ WHEN 'f' THEN 'r' WHEN 'u' THEN 'a' WHEN 'c' THEN 'a' ELSE 's' END,
            'storage', descriptor.t_typ);
        applicable := false;
        key := parameter ->> 'name';
        IF parameter ? 'path' OR parameter ? 'target' THEN
            IF jsonb_typeof(parameter -> 'target') IS DISTINCT FROM 'number' OR (parameter ->> 'target') !~ '^-?[0-9]+$'
                OR jsonb_typeof(parameter -> 'path') IS DISTINCT FROM 'array' OR jsonb_array_length(parameter -> 'path') NOT BETWEEN 1 AND 32 THEN
                RAISE EXCEPTION 'Malformed choice target path';
            END IF;
            IF (parameter ->> 'target')::integer NOT BETWEEN -32768 AND 65535 THEN RAISE EXCEPTION 'Invalid choice target identity'; END IF;
            SELECT id INTO target_id FROM a_type_map
                WHERE id IN (a_www_type_suffix_from_code((parameter ->> 'target')::integer), '1' || a_www_type_suffix_from_code((parameter ->> 'target')::integer))
                    AND pg_object_kind IN ('table','type') ORDER BY length(id) DESC LIMIT 1;
            IF target_id IS NULL THEN RAISE EXCEPTION 'Unpublished choice target'; END IF;
            walk_owner_id := target_id;
            path_index := 0;
            applicable := target_id = in_context ->> 'v_main_type_id';
            FOR path_part IN SELECT * FROM jsonb_array_elements(parameter -> 'path') LOOP
                path_index := path_index + 1;
                IF jsonb_typeof(path_part) <> 'number' OR path_part #>> '{}' !~ '^-?[0-9]+$' OR path_part = '0'::jsonb THEN
                    RAISE EXCEPTION 'Malformed choice field identity';
                END IF;
                SELECT * INTO path_field FROM a_type_field_map WHERE owner_id = walk_owner_id AND field_id = path_part #>> '{}';
                IF NOT FOUND THEN RAISE EXCEPTION 'Unpublished choice target field'; END IF;
                IF path_field.field_type_t_typ NOT IN ('f','u') AND path_index < jsonb_array_length(parameter -> 'path') THEN applicable := false; END IF;
                walk_owner_id := CASE WHEN path_field.field_type_t_typ = 'f' THEN '1' || path_field.field_type_id ELSE path_field.field_type_id END;
            END LOOP;
            IF path_field.field_type_id <> type_id THEN RAISE EXCEPTION 'Choice parameter target type mismatch'; END IF;
            key := 'Filter:' || target_id || ':' || (parameter -> 'path')::text;
            IF applicable THEN
                CALL a_list_table_path(in_context, target_id, 'r', parameter -> 'path', io_plan, field);
            END IF;
        END IF;
        IF key = ANY(keys) THEN RAISE EXCEPTION 'Duplicate choice parameter'; END IF;
        keys := keys || key;
        lhs := a_list_value(field);
        members := '{}';
        FOR value IN SELECT * FROM jsonb_array_elements(parameter -> 'values') LOOP
            rhs := a_list_literal(lhs, value);
            -- Evaluate the existing domain codec even for provider-inapplicable parameters.
            IF rhs -> 'field' ->> 'expr' IS NOT NULL THEN EXECUTE 'SELECT ' || (rhs -> 'field' ->> 'expr'); END IF;
            IF applicable THEN members := members || a_list_compare(lhs, rhs, '='); END IF;
        END LOOP;
        IF applicable THEN predicates := predicates || ('(' || coalesce(nullif(array_to_string(members, ' OR '), ''), 'false') || ')'); END IF;
    END LOOP;
    out_sql := coalesce(nullif(array_to_string(predicates, ' AND '), ''), 'true');
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE PROCEDURE a_call_www_choice(IN ctx a_ctx, INOUT result a_result,
    IN in_json jsonb, INOUT out_json jsonb) AS $$
DECLARE
    source_type record;
    dependency record;
    ref_name text;
    version_name text;
    source_id text;
    search_text text;
    context jsonb;
    plan jsonb := '{"joins":"","paths":{},"join_keys":{}}';
    field jsonb;
    expression text;
    words text[];
    search_word text;
    search_fields jsonb[] := '{}';
    alternatives text[];
    clauses text[] := '{}';
    projection text;
    rows jsonb;
    anchor uuid;
    order_items jsonb := '[]';
    order_sql text;
    term jsonb;
    term_name text;
    term_index integer := 0;
    order_projection text := '';
    forward_sql text := '';
    reverse_sql text := '';
    equality_sql text := 'true';
    preceding_sql text := 'false';
    following_sql text := 'false';
    left_sql text;
    right_sql text;
    preceding_candidates text;
    following_candidates text;
    first_candidates text;
    text_order_type text;
    parameter_sql text;
    hierarchy record;
    bindings jsonb := '{}';
BEGIN
    PERFORM a_list_object(in_json, ARRAY['type', 'text', 'anchor', 'parameters', 'folders_and_items', 'exclude_subtree', 'predefined_description', 'word_search']);
    IF jsonb_typeof(in_json -> 'type') IS DISTINCT FROM 'string'
       OR (in_json ->> 'type') !~ '^[0-9a-f]{4}$'
       OR jsonb_typeof(in_json -> 'text') IS DISTINCT FROM 'string'
       OR char_length(in_json ->> 'text') > 1000 THEN
        RAISE EXCEPTION 'Invalid reference choice request';
    END IF;
    IF in_json ? 'anchor' THEN
        IF jsonb_typeof(in_json -> 'anchor') IS DISTINCT FROM 'string'
            OR (in_json ->> 'anchor') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
            OR right(in_json ->> 'anchor', 4) <> (in_json ->> 'type')
            OR btrim(in_json ->> 'text') <> '' THEN
            RAISE EXCEPTION 'Invalid reference choice anchor';
        END IF;
        anchor := (in_json ->> 'anchor')::uuid;
        IF anchor <= '00000000-0000-0000-0000-00000000ffff'::uuid THEN
            RAISE EXCEPTION 'Reference choice anchor must not be empty';
        END IF;
    END IF;
    source_id := '1' || (in_json ->> 'type');
    search_text := btrim(in_json ->> 'text');
    words := array_remove(string_to_array(search_text, ' '), '');
    IF cardinality(words) > 20 THEN RAISE EXCEPTION 'Search exceeds 20 words'; END IF;
    CALL a_www_require_type_site(ctx, result, source_id);
    IF result.failed THEN RETURN; END IF;
    SELECT * INTO source_type FROM a_type_map WHERE id = source_id AND pg_object_kind = 'table';
    SELECT field_name INTO ref_name FROM a_type_field_map WHERE owner_id = source_id AND field_id = '-1';
    SELECT field_name INTO version_name FROM a_type_field_map WHERE owner_id = source_id AND field_id = '-16';
    IF source_type.id IS NULL OR ref_name IS NULL OR version_name IS NULL THEN RAISE EXCEPTION 'Reference choice source is unavailable'; END IF;
    context := jsonb_build_object('custom', false, 'site', ctx.site, 'v_main_type_id', source_id,
        'main_table', source_type.type_name, 'ref_field', ref_name, 'v_source_relation_oid', source_type.class_oid);
    IF in_json ? 'word_search' THEN
        IF in_json -> 'word_search' IS DISTINCT FROM 'true'::jsonb OR search_text = '' THEN
            RAISE EXCEPTION 'Word search requires nonempty reference text';
        END IF;
        context := context || jsonb_build_object('full_text', true);
    END IF;
    CALL a_choice_parameters(context, in_json -> 'parameters', plan, parameter_sql);
    IF in_json ? 'predefined_description' THEN
        IF in_json->'predefined_description' IS DISTINCT FROM 'true'::jsonb OR source_type.typ <> 'md_characteristic_type_plan'
            OR search_text <> '' OR anchor IS NOT NULL OR jsonb_array_length(in_json->'parameters') IS DISTINCT FROM 1
            OR in_json#>'{parameters,0,path}' IS DISTINCT FROM '[-1]'::jsonb OR in_json#>'{parameters,0,list}' IS DISTINCT FROM 'true'::jsonb
            OR a_www_type_suffix_from_code((in_json#>>'{parameters,0,target}')::integer) IS DISTINCT FROM in_json->>'type'
            OR jsonb_array_length(in_json#>'{parameters,0,values}') NOT BETWEEN 1 AND 50 THEN
            RAISE EXCEPTION 'Expected a predefined characteristic reference filter';
        END IF;
        parameter_sql := format('(%s) AND (r)."predefined_name$" IS NOT NULL', parameter_sql);
    END IF;
    IF in_json ?| ARRAY['folders_and_items','exclude_subtree'] THEN
        SELECT * INTO STRICT hierarchy FROM a_choice_hierarchy_plan(source_id,in_json - ARRAY['type','text','anchor','parameters','predefined_description','word_search'],false);
        parameter_sql := format('(%s) AND (%s)',parameter_sql,hierarchy.predicate);
        bindings := hierarchy.bindings;
    END IF;
    projection := format('%L, (r).%I::text', '-1', ref_name);
    projection := projection || format(', %L, to_jsonb((r).%I)', '-16', version_name);
    FOR dependency IN SELECT * FROM a_type_field_map WHERE owner_id = source_id AND field_id NOT IN ('-1', '-16') ORDER BY attnum LOOP
        IF dependency.field_id = '-7' AND NOT coalesce(dependency.included_in_representation,false) AND EXISTS (
            SELECT FROM a_type_field_map scoped WHERE scoped.owner_id=source_id
                AND scoped.use_for IN ('for_folder','for_item') AND scoped.included_in_representation
        ) THEN
            projection := projection || format(', %L, to_jsonb((r).%I)',dependency.field_id,dependency.field_name);
        END IF;
        IF in_json ? 'predefined_description' AND dependency.field_id = '-2' OR coalesce(dependency.included_in_representation,
            dependency.owner_typ IN ('md_catalog','md_exchange_plan') AND dependency.field_name = 'description$' OR
            dependency.owner_typ = 'md_document' AND dependency.field_name IN ('code$', 'date$')) THEN
            IF NOT coalesce(dependency.field_typ IN ('a','s') AND dependency.field_type_typ IN
                ('md_string','md_number','md_boolean','md_temporal'), false) THEN
                RAISE EXCEPTION '%.%: scalar-only representation requires an ordinary String, Number, Boolean or Temporal field; role %, value type %',
                    source_type.type_name, dependency.field_name, dependency.field_typ, dependency.field_type_typ;
            END IF;
            projection := projection || format(', %L, to_jsonb((r).%I)', dependency.field_id, dependency.field_name);
            IF dependency.field_typ NOT IN ('t', 'q') AND (
                dependency.field_type_t_typ IN ('f', 'u') OR
                dependency.field_type_typ IN ('md_boolean', 'md_number', 'md_string', 'md_temporal', 'md_scalar_ref_union')
            ) THEN
                order_items := order_items || jsonb_build_array(jsonb_build_object('1', jsonb_build_object(
                    '1', '00000000-0000-0000-0000-00000001fb5c', '2', true,
                    '4', jsonb_build_object('1', jsonb_build_array(dependency.field_id::integer)))));
            END IF;
        END IF;
        IF search_text <> '' AND coalesce(dependency.included_in_search_representation, dependency.included_in_representation,
            dependency.owner_typ IN ('md_catalog','md_exchange_plan') AND dependency.field_name = 'description$' OR
            dependency.owner_typ = 'md_document' AND dependency.field_name IN ('code$', 'date$')) THEN
            CALL a_list_table_path(context, source_id, 'r', jsonb_build_array(dependency.field_id::integer), plan, field);
            search_fields := array_append(search_fields, field);
        END IF;
    END LOOP;
    FOREACH search_word IN ARRAY words LOOP
        alternatives := '{}';
        FOREACH field IN ARRAY search_fields LOOP
            CALL a_list_search_field(context, field, jsonb_build_array(3, search_word),
                CASE WHEN in_json ? 'word_search' THEN 2 ELSE 1 END, true, 0, plan, expression);
            alternatives := alternatives || expression;
        END LOOP;
        clauses := clauses || ('(' || coalesce(nullif(array_to_string(alternatives, ' OR '), ''), 'false') || ')');
    END LOOP;
    CALL a_list_compile_order(context, jsonb_build_object('5', order_items), plan, order_sql);
    -- The identity tie-breaker makes equal presentations and NULLs unambiguous.
    plan := jsonb_set(plan, '{order_terms}', (plan -> 'order_terms') || jsonb_build_array(
        jsonb_build_object('expr', format('(r).%I', ref_name), 'direction', ' ASC')));
    FOR term IN SELECT value FROM jsonb_array_elements(plan -> 'order_terms') LOOP
        term_name := '__o' || term_index;
        order_projection := order_projection || format(', (%s) AS %I', term ->> 'expr', term_name);
        IF term ->> 'redundant_rank' IS DISTINCT FROM 'true' THEN
            forward_sql := concat_ws(', ', nullif(forward_sql, ''), format('%I ASC NULLS FIRST', term_name));
            reverse_sql := concat_ws(', ', nullif(reverse_sql, ''), format('%I DESC NULLS LAST', term_name));
        END IF;
        left_sql := format('b.%I', term_name);
        right_sql := format('a.%I', term_name);
        preceding_sql := preceding_sql || format(' OR (%s AND ((%s IS NULL AND %s IS NOT NULL) OR %s < %s))',
            equality_sql, left_sql, right_sql, left_sql, right_sql);
        following_sql := following_sql || format(' OR (%s AND ((%s IS NOT NULL AND %s IS NULL) OR %s > %s))',
            equality_sql, left_sql, right_sql, left_sql, right_sql);
        equality_sql := equality_sql || format(' AND %s IS NOT DISTINCT FROM %s', left_sql, right_sql);
        term_index := term_index + 1;
    END LOOP;
    preceding_candidates := format('SELECT b.* FROM base AS b WHERE (%s) ORDER BY %s LIMIT 51', preceding_sql, reverse_sql);
    following_candidates := format('SELECT b.* FROM base AS b WHERE (%s) ORDER BY %s LIMIT 51', following_sql, forward_sql);
    first_candidates := format('SELECT * FROM base ORDER BY %s LIMIT 51', forward_sql);
    IF jsonb_array_length(plan -> 'order_terms') = 3 AND plan #>> '{order_terms,1,slot}' = 's' THEN
        text_order_type := plan #>> '{order_terms,0,value,field,type}';
        IF EXISTS (SELECT 1 FROM a_type_map WHERE id = text_order_type AND typ = 'md_string') THEN
            preceding_candidates := a_choice_text_candidates(true, true);
            following_candidates := a_choice_text_candidates(true, false);
            first_candidates := a_choice_text_candidates(false, false);
        END IF;
    END IF;
    -- All anchor, neighbor and presentation reads share one RLS statement.
    -- Counts below inspect only the bounded candidate sets, never the source.
    SELECT q.rows INTO rows FROM a_execute_rls_list_query(format($choice$
        WITH base AS NOT MATERIALIZED (
            SELECT (r).%1$I AS ref_value %3$s
            FROM %4$I.%5$I AS r %6$s WHERE (r).%1$I > %7$L::uuid AND (%8$s)
        ), anchor AS MATERIALIZED (
            SELECT * FROM base WHERE ref_value = %9$L::uuid
        ), preceding AS MATERIALIZED (
            SELECT portion.* FROM anchor AS a CROSS JOIN LATERAL (
                SELECT * FROM (%10$s) candidates ORDER BY %12$s LIMIT 51
            ) AS portion
        ), following AS MATERIALIZED (
            SELECT portion.* FROM anchor AS a CROSS JOIN LATERAL (
                SELECT * FROM (%11$s) candidates ORDER BY %13$s LIMIT 51
            ) AS portion
        ), first_page AS MATERIALIZED (
            SELECT * FROM (%14$s) candidates WHERE NOT EXISTS (SELECT 1 FROM anchor) ORDER BY %13$s LIMIT 51
        ), budgets AS (
            SELECT least((SELECT count(*) FROM preceding),
                greatest(24, 49 - (SELECT count(*) FROM following))) AS before_size
        ), selected AS (
            (SELECT * FROM preceding ORDER BY %12$s LIMIT (SELECT before_size FROM budgets))
            UNION ALL SELECT * FROM anchor
            UNION ALL (SELECT * FROM following ORDER BY %13$s LIMIT (SELECT 49 - before_size FROM budgets))
            UNION ALL (SELECT * FROM first_page ORDER BY %13$s LIMIT 50)
        )
        SELECT 0::integer, jsonb_build_object(
            'rows', coalesce((SELECT jsonb_agg(jsonb_build_object(%2$s) ORDER BY %13$s)
                FROM %4$I.%5$I AS r JOIN selected ON (r).%1$I = selected.ref_value), '[]'::jsonb),
            'more', (SELECT count(*) FROM preceding) + (SELECT count(*) FROM following)
                + (SELECT count(*) FROM anchor) + (SELECT count(*) FROM first_page) > 50)
    $choice$, ref_name, projection, order_projection, current_schema(), source_type.type_name,
        plan ->> 'joins', '00000000-0000-0000-0000-00000000ffff',
        '(' || parameter_sql || ') AND (' || CASE WHEN search_text = '' THEN 'true' ELSE coalesce(nullif(array_to_string(clauses, ' AND '), ''), 'false') END || ')',
        anchor, preceding_candidates, following_candidates, reverse_sql, forward_sql, first_candidates
    ), NULL, current_schema(),bindings) q;
    out_json := rows;
EXCEPTION WHEN OTHERS THEN
    CALL a_log_exception(result.msg, result.failed, false, SQLSTATE, SQLERRM, SQLERRM);
END;
$$ LANGUAGE plpgsql;
