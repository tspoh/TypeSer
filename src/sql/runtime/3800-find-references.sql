-- Build paths from the published PG types. Only branches that can contain one
-- of the requested reference types participate in the generated SELECTs.
CREATE OR REPLACE FUNCTION a_reference_tables()
RETURNS TABLE(id text, table_name text, kind a_type_typ, sites a_site_ref[], marked boolean)
LANGUAGE plpgsql STABLE AS $$
BEGIN
    RETURN QUERY SELECT m.id, m.type_name, m.typ, m.sites,
        EXISTS (SELECT FROM a_type_field_map f WHERE f.owner_id = m.id
            AND f.field_typ = 's' AND f.field_id = '-9' AND f.field_name = 'is_deleted$' AND f.field_type_typ = 'md_boolean')
    FROM a_type_map m
    WHERE left(m.id, 1) = '1' AND m.t_typ = 't' AND m.pg_object_kind = 'table'
      AND m.typ IN ('md_catalog','md_document','md_characteristic_type_plan','md_chart_of_accounts','md_exchange_plan','md_settings',
                    'md_info_register','md_independent_info_register','md_accumulation_register','md_turnover_register','md_accounting_register')
      AND m.type_name NOT IN ('a_event_log','md_dynamic_view','app_web_socket');
END;
$$;

CREATE OR REPLACE FUNCTION a_reference_paths(target_types text[])
RETURNS TABLE(root_id text, leaf_id text, value_sql text, joins_sql text, path_sql text, storage_sql text)
LANGUAGE plpgsql STABLE AS $$
BEGIN
    RETURN QUERY WITH RECURSIVE
    edges AS MATERIALIZED (
        SELECT f.owner_id AS parent, f.field_type_id AS child, f.field_name AS field,
               f.field_typ = 't' AS many, f.owner_typ = 'md_scalar_ref_union' AS union_arm,
               NULL::text AS raw_type
        FROM a_type_field_map f
        WHERE f.field_type_t_typ IN ('f','u','c','s','r','t')
          AND (f.owner_typ <> 'md_scalar_ref_union' OR f.field_name = 'r')
        UNION ALL
        SELECT s.id, r.id, NULL, false, false, r.type_name
        FROM a_type_map s JOIN a_type_map r ON r.id = '2' || right(s.id, 4) AND r.t_typ = 'r'
        WHERE s.t_typ = 's'
    ), leaves AS MATERIALIZED (
        SELECT id FROM a_type_map WHERE t_typ IN ('f','u') AND reference_type_ids && target_types
    ), reachable(id) AS (
        SELECT id FROM leaves UNION SELECT e.parent FROM edges e JOIN reachable r ON r.id = e.child
    ), paths(root, node, seen, val, joins, human, storage) AS (
        SELECT t.id, t.id, ARRAY[t.id], 't'::text, ''::text, quote_literal(''), 'ARRAY[]::text[]'::text
        FROM a_reference_tables() t JOIN reachable r ON r.id = t.id
        UNION ALL
        SELECT p.root, e.child, p.seen || e.child,
            CASE WHEN e.raw_type IS NOT NULL THEN format('(%s)::%I',p.val,e.raw_type)
                 WHEN e.many THEN format('(%1$s)[array_lower(%1$s,1) + %2$s.ordinality::int - 1]', v.field, v.alias)
                 ELSE v.field END,
            p.joins || CASE WHEN e.many THEN format(' CROSS JOIN LATERAL (SELECT u.ordinality FROM unnest(%s) WITH ORDINALITY AS u) AS %I',v.field,v.alias) ELSE '' END,
            p.human || CASE WHEN e.raw_type IS NOT NULL OR e.union_arm THEN ''
                ELSE format(' || %L', CASE WHEN p.node = p.root THEN e.field ELSE '.' || e.field END) ||
                  CASE WHEN e.many THEN format(' || ''['' || %s.ordinality || '']''',v.alias) ELSE '' END END,
            p.storage || CASE WHEN e.raw_type IS NULL THEN format(' || ARRAY[%L]', e.field) ELSE '' END ||
                CASE WHEN e.many THEN format(' || ARRAY[(%s.ordinality - 1)::text]',v.alias) ELSE '' END
        FROM paths p JOIN edges e ON e.parent = p.node JOIN reachable r ON r.id = e.child
        CROSS JOIN LATERAL (SELECT CASE WHEN p.node = p.root THEN format('t.%I',coalesce(e.field,'')) ELSE format('(%s).%I',p.val,coalesce(e.field,'')) END AS field,
                                'a' || cardinality(p.seen) AS alias) v
        WHERE NOT e.child = ANY(p.seen) AND NOT (p.node = p.root AND e.field IS NOT DISTINCT FROM 'ref$')
    )
    SELECT p.root,p.node,p.val,p.joins,p.human,p.storage FROM paths p JOIN leaves l ON l.id = p.node;
END;
$$;

-- key uses physical column names. storage_path uses JSON array indices (zero
-- based); the path shown to the operator uses one-based row numbers.
DROP TYPE IF EXISTS a_reference_hit CASCADE;
CREATE TYPE a_reference_hit AS (
    target_ref uuid, source_type_id text, source_type text, source_ref uuid, source_key jsonb,
    source_presentation text, source_is_deleted boolean, field_path text, storage_path text[],
    leaf_type_id text, source_version text, recorder_ref uuid, blocks_deletion boolean, clear_removes_value boolean
);

CREATE OR REPLACE FUNCTION a_find_references(targets uuid[], visible_at a_site_ref DEFAULT NULL)
RETURNS SETOF a_reference_hit LANGUAGE plpgsql STABLE AS $$
DECLARE
    target_types text[];
    rel record;
    field_path record;
    keys text;
    key_sql text;
    ref_sql text;
    recorder_sql text;
    label_sql text;
    binding jsonb;
    version_sql text;
    predicate_sql text;
    branch text;
    parts text[];
    statement text;
    visible_rows jsonb;
BEGIN
    SELECT array_agg(DISTINCT v),array_agg(DISTINCT '1' || right(v::text,4)) INTO targets,target_types FROM unnest(targets) v
    WHERE v IS NOT NULL AND left(replace(v::text,'-',''),28) <> repeat('0',28);
    IF target_types IS NULL THEN RETURN; END IF;
    FOR rel IN
        SELECT t.*, grouped.paths FROM a_reference_tables() t
        JOIN (SELECT p.root_id,jsonb_agg(to_jsonb(p)) paths FROM a_reference_paths(target_types) p GROUP BY p.root_id) grouped
          ON grouped.root_id = t.id
        WHERE visible_at IS NULL OR visible_at = ANY(t.sites)
    LOOP
        parts := '{}';
        binding := CASE WHEN rel.kind = 'md_independent_info_register' THEN a_characteristic_bindings('register',rel.id) -> 0 END;
        recorder_sql := 'NULL::uuid';
        IF rel.kind IN ('md_catalog','md_document','md_characteristic_type_plan','md_chart_of_accounts','md_exchange_plan','md_settings') THEN
            ref_sql := 't."ref$"::uuid';
            key_sql := 'NULL::jsonb';
            label_sql := 'coalesce(nullif(presentation(t)::text,'''') , t."ref$"::text)';
            version_sql := 't."version$"::text';
        ELSE
            ref_sql := 'NULL::uuid';
            IF rel.kind <> 'md_independent_info_register' THEN recorder_sql := 't."recorder$"::uuid'; END IF;
            SELECT string_agg(format('%L,t.%I',f.field_name,f.field_name),',' ORDER BY f.attnum)
            INTO keys FROM a_type_field_map f WHERE f.owner_id = rel.id AND
                (CASE WHEN rel.kind = 'md_independent_info_register' THEN (f.field_typ = 'd' OR f.field_id = '-13')
                      ELSE f.field_name IN ('recorder$','rn$') END);
            key_sql := format('jsonb_build_object(%s)',keys);
            label_sql := format('%L || '' '' || (%s)::text',rel.table_name,key_sql);
            version_sql := 'md5(to_jsonb(t)::text)';
        END IF;
        FOR field_path IN SELECT * FROM jsonb_to_recordset(rel.paths)
            AS f(leaf_id text,value_sql text,joins_sql text,path_sql text,storage_sql text)
        LOOP
            predicate_sql := format('%s = ANY(%s)', field_path.value_sql, CASE WHEN visible_at IS NULL THEN '$1'
                ELSE 'ARRAY(SELECT v::uuid FROM jsonb_array_elements_text($2) v)' END);
            branch := format('SELECT %s::uuid,%L::text,%L::text,%s,%s,%s,%s,%s,%s,%L::text,%s,%s,%s,%s FROM %I.%I t%s WHERE %s',
                field_path.value_sql,rel.id,rel.table_name,ref_sql,key_sql,label_sql,
                CASE WHEN rel.marked THEN 't."is_deleted$"::boolean' ELSE 'NULL::boolean' END,
                field_path.path_sql,field_path.storage_sql,field_path.leaf_id,version_sql,recorder_sql,
                CASE WHEN recorder_sql = 'NULL::uuid' THEN 'true' ELSE format('%s IS DISTINCT FROM %s',recorder_sql,field_path.value_sql) END,
                CASE WHEN binding IS NULL THEN 'false' ELSE format('(%s) IN (%L,%L)',
                    field_path.path_sql,binding->>'register_object',binding->>'register_value') END,
                current_schema(),rel.table_name,field_path.joins_sql,predicate_sql);
            parts := array_append(parts,branch);
        END LOOP;
        statement := array_to_string(parts,' UNION ALL ');
        IF visible_at IS NULL THEN
            RETURN QUERY EXECUTE statement USING targets;
        ELSE
            SELECT q.rows INTO visible_rows FROM a_execute_rls_list_query(format(
                'SELECT 0,jsonb_agg(to_jsonb(h)) FROM (%s) h(target_ref,source_type_id,source_type,source_ref,source_key,source_presentation,source_is_deleted,field_path,storage_path,leaf_type_id,source_version,recorder_ref,blocks_deletion,clear_removes_value)',
                statement),NULL,current_schema(),to_jsonb(targets)) q;
            RETURN QUERY SELECT * FROM jsonb_populate_recordset(NULL::a_reference_hit,coalesce(visible_rows,'[]'));
        END IF;
    END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION a_find_references(target uuid) RETURNS SETOF a_reference_hit
LANGUAGE sql STABLE AS $$ SELECT * FROM a_find_references(ARRAY[target]) $$;
REVOKE ALL ON FUNCTION a_reference_tables(), a_reference_paths(text[]),
    a_find_references(uuid[],a_site_ref), a_find_references(uuid) FROM PUBLIC,r1_runtime;
