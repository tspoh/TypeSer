-- Publication rebuilds the complete projection. Recorder writes pass their old/new keys.
DROP PROCEDURE IF EXISTS a_call_rebuild_register_auxiliary CASCADE;
CREATE PROCEDURE a_call_rebuild_register_auxiliary(IN in_type_id text, IN in_keys jsonb DEFAULT NULL) AS
$$
DECLARE
    register_type record;
    aux record;
    field record;
    kind text;
    is_slice boolean;
    column_names text[];
    select_fields text[];
    dimensions text[];
    groups text[];
    key_types text[];
    source_filter text[];
    target_filter text[];
    pk text[];
    pk_match text[];
    assignments text[];
    changed text[];
    nonzero text[];
    next_fields text[];
    nonzero_totals text[];
    delta_cte text;
    signed_value text;
    bucket text;
    direction text;
    relation text;
    desired text;
    statement text;
BEGIN
    IF in_keys = '[]'::jsonb THEN RETURN; END IF;
    SELECT * INTO STRICT register_type FROM a_type_map
    WHERE id = in_type_id AND t_typ = 't' AND id ~ '^1[0-9a-f]{4}$'
      AND typ IN ('md_independent_info_register', 'md_info_register', 'md_accumulation_register', 'md_turnover_register');
    IF in_keys IS NULL THEN
        EXECUTE format('LOCK TABLE %I.%I IN SHARE ROW EXCLUSIVE MODE', current_schema(), register_type.type_name);
    END IF;

    FOR aux IN SELECT * FROM a_type_map
        WHERE t_typ = 't' AND right(id, 4) = right(in_type_id, 4) AND left(id, 1) IN ('3','4','5','6')
        ORDER BY id
    LOOP
        kind := left(aux.id, 1);
        is_slice := kind IN ('3','4');
        relation := format('%I.%I', current_schema(), aux.type_name);
        column_names := '{}'; select_fields := '{}'; dimensions := '{}'; groups := '{}';
        key_types := '{}';
        source_filter := CASE WHEN register_type.typ = 'md_independent_info_register' THEN ARRAY['true'] ELSE ARRAY['source."active$"'] END;
        target_filter := ARRAY['true'];
        pk := '{}'; pk_match := '{}'; assignments := '{}'; changed := '{}'; nonzero := '{}';
        next_fields := '{}'; nonzero_totals := '{}'; delta_cte := '';
        FOR field IN SELECT * FROM a_type_field_map WHERE owner_id = aux.id ORDER BY attnum LOOP
            column_names := array_append(column_names, format('%I', field.field_name));
            IF field.field_typ = 'd' THEN
                dimensions := dimensions || format('source.%I', field.field_name);
                groups := groups || format('source.%I', field.field_name);
                next_fields := next_fields || format('k.%I', field.field_name);
            END IF;
            IF field.field_typ = 'd' OR (kind = '6' AND field.field_name = 'period$') THEN
                key_types := key_types || format('%I %I.%I', field.field_name, current_schema(), field.field_type_name);
            END IF;
            IF in_keys IS NOT NULL AND field.field_typ = 'd' THEN
                source_filter := source_filter || format('source.%1$I %2$s k.%1$I', field.field_name,
                    CASE WHEN in_keys @> jsonb_build_array(jsonb_build_object(field.field_name, NULL))
                         THEN 'IS NOT DISTINCT FROM' ELSE '=' END);
                target_filter := target_filter || format('stored.%1$I = k.%1$I', field.field_name);
            END IF;

            IF is_slice OR field.field_typ = 'd' THEN
                select_fields := select_fields || format('source.%I', field.field_name);
            ELSIF field.field_name = 'period$' THEN
                bucket := CASE kind WHEN '5' THEN 'timestamp ''3999-11-01''' ELSE 'date_trunc(''month'', source."period$")' END;
                select_fields := select_fields || format('%s::%I.%I AS %I', bucket, current_schema(), field.field_type_name, field.field_name);
                IF kind = '6' THEN
                    next_fields := array_append(next_fields, 'k."period$"');
                    groups := array_append(groups, bucket);
                    IF in_keys IS NOT NULL THEN
                        source_filter := array_append(source_filter, 'source."period$" >= k."period$" AND source."period$" < k."period$" + interval ''1 month''');
                        target_filter := array_append(target_filter, 'stored."period$" = k."period$"');
                    END IF;
                ELSE
                    next_fields := array_append(next_fields, 'timestamp ''3999-11-01'' AS "period$"');
                    target_filter := array_append(target_filter, 'stored."period$" = timestamp ''3999-11-01''');
                END IF;
            ELSIF field.field_typ IN ('i','r') THEN
                signed_value := CASE WHEN kind = '5' THEN format('CASE WHEN source."is_debit$" THEN source.%1$I ELSE -source.%1$I END', field.field_name)
                                     ELSE format('source.%I', field.field_name) END;
                select_fields := select_fields || format('sum(%s)::%I.%I AS %I', signed_value, current_schema(), field.field_type_name, field.field_name);
                nonzero := nonzero || format('sum(%s) <> 0', signed_value);
                -- Deltas can exceed the resource domain even when the resulting total fits.
                key_types := key_types || format('%I numeric', field.field_name);
                next_fields := next_fields || format('coalesce(stored.%1$I::numeric, 0) + coalesce(k.%1$I, 0) AS %1$I', field.field_name);
                nonzero_totals := nonzero_totals || format('k.%I <> 0', field.field_name);
            END IF;

            IF field.field_typ = 'd' OR (NOT is_slice AND field.field_name = 'period$') THEN
                pk := pk || format('%I', field.field_name);
                pk_match := pk_match || format('d.%1$I = stored.%1$I', field.field_name);
            ELSE
                assignments := assignments || format('%1$I = EXCLUDED.%1$I', field.field_name);
                changed := changed || format('stored.%1$I IS DISTINCT FROM EXCLUDED.%1$I', field.field_name);
            END IF;
        END LOOP;

        IF is_slice AND cardinality(pk) = 0 THEN pk := ARRAY['(true)']; pk_match := ARRAY['true']; END IF;
        desired := format('SELECT %s%s FROM %I.%I AS source WHERE %s',
            CASE WHEN is_slice AND in_keys IS NULL AND cardinality(dimensions) > 0
                 THEN format('DISTINCT ON (%s) ', array_to_string(dimensions, ', ')) ELSE '' END,
            array_to_string(select_fields, ', '), current_schema(), register_type.type_name, array_to_string(source_filter, ' AND '));
        IF is_slice THEN
            direction := CASE WHEN kind = '3' THEN 'ASC' ELSE 'DESC' END;
            desired := desired || format(' ORDER BY %s source."period$" %s',
                CASE WHEN in_keys IS NULL AND cardinality(dimensions) > 0 THEN array_to_string(dimensions, ', ') || ',' ELSE '' END,
                direction);
            IF register_type.typ <> 'md_independent_info_register' THEN
                desired := desired || format(', source."recorder$" %s, source."rn$" %s', direction, direction);
            END IF;
            IF in_keys IS NOT NULL OR cardinality(dimensions) = 0 THEN desired := desired || ' LIMIT 1'; END IF;
        ELSE
            IF cardinality(nonzero) = 0 OR NOT (format('%I','period$') = ANY(column_names)) THEN
                RAISE EXCEPTION 'Register totals require period and resources';
            END IF;
            IF cardinality(groups) > 0 THEN desired := desired || ' GROUP BY ' || array_to_string(groups, ', '); END IF;
            desired := desired || ' HAVING ' || array_to_string(nonzero, ' OR ');
        END IF;

        IF in_keys IS NULL THEN
            EXECUTE format('DELETE FROM %s', relation);
            EXECUTE format('INSERT INTO %s (%s) %s', relation, array_to_string(column_names, ', '), desired);
        ELSE
            IF NOT is_slice THEN
                delta_cte := format('next_totals AS MATERIALIZED (SELECT %s FROM touched k LEFT JOIN %s AS stored ON %s), ',
                    array_to_string(next_fields, ', '), relation, array_to_string(target_filter, ' AND '));
                statement := format('SELECT %s FROM next_totals k WHERE %s',
                    array_to_string(column_names, ', '), array_to_string(nonzero_totals, ' AND '));
                IF cardinality(nonzero_totals) > 1 THEN
                    -- A zero component of a nonzero row may mean SUM(all NULL) or an actual zero.
                    -- Only these mixed keys need the movements to distinguish the two.
                    statement := statement || format(' UNION ALL SELECT hit.* FROM next_totals k CROSS JOIN LATERAL (%s) hit '
                        'WHERE (%s) AND NOT (%s)', desired, array_to_string(nonzero_totals, ' OR '), array_to_string(nonzero_totals, ' AND '));
                END IF;
                desired := statement;
            ELSE
                desired := format('SELECT hit.* FROM touched k CROSS JOIN LATERAL (%s) AS hit', desired);
            END IF;
            -- A stale slice winner and its replacement have different primary keys.
            statement := format(
                'WITH touched AS MATERIALIZED (SELECT * FROM jsonb_to_recordset($1) AS typed(%s)), '
                '%sdesired AS MATERIALIZED (%s), '
                'removed AS (DELETE FROM %s AS stored USING touched k WHERE %s '
                'AND NOT EXISTS (SELECT FROM desired d WHERE %s)) '
                'INSERT INTO %s AS stored (%s) SELECT %s FROM desired ORDER BY %s ON CONFLICT (%s) %s',
                CASE WHEN cardinality(key_types) = 0 THEN '_singleton boolean' ELSE array_to_string(key_types, ', ') END, delta_cte, desired,
                relation, array_to_string(target_filter, ' AND '), array_to_string(pk_match, ' AND '),
                relation, array_to_string(column_names, ', '), array_to_string(column_names, ', '), CASE WHEN is_slice AND cardinality(key_types) = 0 THEN column_names[1] ELSE array_to_string(pk, ', ') END, array_to_string(pk, ', '),
                CASE WHEN cardinality(assignments) = 0 THEN 'DO NOTHING' ELSE
                    'DO UPDATE SET ' || array_to_string(assignments, ', ') || ' WHERE ' || array_to_string(changed, ' OR ') END);
            EXECUTE statement USING in_keys;
        END IF;
    END LOOP;
END;
$$ LANGUAGE plpgsql;

DROP PROCEDURE IF EXISTS a_call_json_register_set CASCADE;
CREATE PROCEDURE a_call_json_register_set(
    IN ctx a_ctx,
    INOUT result a_result,
    IN in_type_id text,
    IN in_mode text,
    IN in_recorder uuid,
    IN in_rows jsonb,
    INOUT out_data jsonb
) AS
$$
DECLARE
    register_type record;
    field record;
    input_row jsonb;
    columns_sql text[] := '{}';
    field_ids text[] := '{}';
    rows_sql text[] := '{}';
    values_sql text[];
    key_ids text[] := '{}';
    key_columns_sql text[] := '{}';
    logical_key_columns_sql text[] := '{}';
    logical_key_match_sql text[] := '{}';
    output_expr text;
    statement text;
    recorder_field record;
    duplicate_keys boolean;
    recorder_matches boolean;
    conflicting_row_number text;
    value_sql text;
    key_projection text[] := '{}';
    lock_fields text[] := '{}';
    delta_fields text[] := '{}';
    group_positions text;
    movement_sources text[] := '{}';
    old_rows_sql text;
    touched_keys jsonb := '[]';
    key_locks integer[];
    key_lock integer;
BEGIN
    out_data := '[]';
    IF result.failed THEN RETURN; END IF;
    SELECT * INTO register_type
    FROM a_type_map
    WHERE id = in_type_id
      AND t_typ = 't'
      AND id ~ '^1[0-9a-f]{4}$'
      AND typ IN ('md_info_register', 'md_accumulation_register', 'md_turnover_register');
    IF NOT FOUND THEN RAISE EXCEPTION 'Expected a published recorder-owned register'; END IF;
    IF register_type.typ = 'md_info_register' AND register_type.register_periodicity IS NULL THEN
        RAISE EXCEPTION 'Published information register periodicity is absent';
    END IF;
    IF in_mode NOT IN ('read', 'replace', 'append', 'delete') OR in_mode IS NULL THEN
        RAISE EXCEPTION 'Unknown recorder register-set mode';
    END IF;
    IF in_recorder IS NULL THEN RAISE EXCEPTION 'Recorder register-set scope is required'; END IF;
    IF jsonb_typeof(in_rows) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Register set requires a record array'; END IF;
    IF in_mode = 'read' AND in_rows <> '[]' THEN RAISE EXCEPTION 'Read does not accept candidate records'; END IF;
    IF in_mode <> 'read' AND (cardinality(register_type.before_write) > 0 OR cardinality(register_type.on_write) > 0) THEN
        RAISE EXCEPTION 'Recorder register-set write events are not implemented';
    END IF;

    SELECT * INTO recorder_field
    FROM a_type_field_map
    WHERE owner_id = in_type_id AND field_name = 'recorder$';
    IF NOT FOUND THEN RAISE EXCEPTION 'Recorder field is absent from register'; END IF;

    FOR field IN SELECT * FROM a_type_field_map WHERE owner_id = in_type_id ORDER BY attnum LOOP
        columns_sql := columns_sql || format('%I', field.field_name);
        field_ids := field_ids || field.field_id;
        IF field.field_typ = 'd' THEN
            key_projection := key_projection || format('movement.%I', field.field_name);
            lock_fields := lock_fields || format('k.%I', field.field_name);
        ELSIF field.field_name = 'period$' AND register_type.typ = 'md_turnover_register' THEN
            key_projection := key_projection || format('date_trunc(''month'', movement.%1$I) AS %1$I', field.field_name);
            lock_fields := lock_fields || format('k.%I', field.field_name);
        ELSIF register_type.typ IN ('md_accumulation_register','md_turnover_register') AND field.field_typ IN ('i','r') THEN
            delta_fields := delta_fields || format('sum(movement._change * %2$s movement.%1$I::numeric) FILTER (WHERE movement."active$") AS %1$I',
                field.field_name, CASE WHEN register_type.typ = 'md_accumulation_register'
                    THEN '(CASE WHEN movement."is_debit$" THEN 1 ELSE -1 END) *' ELSE '' END);
        END IF;
        IF field.field_name IN ('recorder$', 'rn$') THEN
            key_ids := key_ids || field.field_id;
            key_columns_sql := key_columns_sql || format('%I', field.field_name);
        END IF;
        IF register_type.typ = 'md_info_register'
           AND register_type.register_periodicity <> 'recorder_position'
           AND (
               field.field_typ = 'd'
               OR (
                   field.field_name = 'period$'
                   AND register_type.register_periodicity IN ('second', 'day', 'month', 'quarter', 'year')
               )
           )
        THEN
            logical_key_columns_sql := logical_key_columns_sql || format('source.%I', field.field_name);
            logical_key_match_sql := logical_key_match_sql || format(
                'target.%1$I IS NOT DISTINCT FROM source.%1$I', field.field_name
            );
        END IF;
    END LOOP;
    IF cardinality(key_ids) <> 2 THEN RAISE EXCEPTION 'Recorder register requires recorder and row-number keys'; END IF;
    output_expr := a_conf_full_json_expr(in_type_id, 'target', false);

    IF in_mode = 'read' THEN
        statement := format(
            'SELECT coalesce(jsonb_agg(%1$s ORDER BY target.%2$I), ''[]''::jsonb) FROM %3$I.%4$I AS target WHERE target.%5$I = $1::%3$I.%6$I',
            output_expr, 'rn$', current_schema(), register_type.type_name, recorder_field.field_name, recorder_field.field_type_name
        );
        EXECUTE statement INTO out_data USING in_recorder;
        RETURN;
    END IF;

    FOR input_row IN SELECT value FROM jsonb_array_elements(in_rows) LOOP
        IF jsonb_typeof(input_row) IS DISTINCT FROM 'object' OR
            a_conf_ignored_json_field_count(in_type_id, NULL, input_row) > 0 THEN
            RAISE EXCEPTION 'Register record contains unknown, malformed, or unavailable field ids';
        END IF;
        IF in_mode = 'delete' THEN
            IF NOT input_row ?& key_ids OR EXISTS (
                SELECT 1 FROM jsonb_object_keys(input_row) id WHERE NOT id = ANY(key_ids)
            ) THEN
                RAISE EXCEPTION 'Register deletion accepts only recorder and row-number keys';
            END IF;
        ELSIF NOT input_row ?& field_ids THEN
            RAISE EXCEPTION 'Register write requires every published field';
        END IF;
        values_sql := '{}';
        FOR field IN SELECT * FROM a_type_field_map WHERE owner_id = in_type_id ORDER BY attnum LOOP
            value_sql := a_conf_json_value_sql(
                'field', field.field_type_id, field.field_typ, input_row -> field.field_id
            );
            IF field.field_name = 'period$'
               AND register_type.typ = 'md_info_register'
               AND register_type.register_periodicity IN ('second', 'day', 'month', 'quarter', 'year')
            THEN
                value_sql := format(
                    'date_trunc(%L, %s)::%I.%I', register_type.register_periodicity, value_sql,
                    current_schema(), field.field_type_name
                );
            END IF;
            values_sql := values_sql || value_sql;
        END LOOP;
        rows_sql := rows_sql || ('(' || array_to_string(values_sql, ', ') || ')');
    END LOOP;

    IF cardinality(rows_sql) > 0 THEN
        EXECUTE format(
            'SELECT bool_and(source.%1$I = $1::%2$I.%3$I), EXISTS (SELECT 1 FROM (VALUES %4$s) AS duplicate(%5$s) GROUP BY %6$s HAVING count(*) > 1) '
            'FROM (VALUES %4$s) AS source(%5$s)',
            recorder_field.field_name, current_schema(), recorder_field.field_type_name,
            array_to_string(rows_sql, ', '), array_to_string(columns_sql, ', '), array_to_string(key_columns_sql, ', ')
        ) INTO recorder_matches, duplicate_keys USING in_recorder;
        IF NOT recorder_matches THEN RAISE EXCEPTION 'Register row recorder is outside the requested scope'; END IF;
        IF duplicate_keys THEN RAISE EXCEPTION 'Duplicate recorder and row number in register set'; END IF;
    END IF;

    -- Serialize replacements of the same recorder before observing its old movements.
    PERFORM pg_advisory_xact_lock(hashtext(current_schema() || ':recorder:' || in_type_id), hashtext(in_recorder::text));
    IF in_mode = 'replace' OR (in_mode = 'delete' AND cardinality(rows_sql) > 0) THEN
        old_rows_sql := format('SELECT -1 AS _change, %s FROM %I.%I WHERE %I = $1::%I.%I',
            array_to_string(columns_sql, ', '), current_schema(), register_type.type_name,
            recorder_field.field_name, current_schema(), recorder_field.field_type_name);
        IF in_mode = 'delete' THEN
            old_rows_sql := old_rows_sql || format(' AND "rn$" IN (SELECT removed."rn$" FROM (VALUES %s) AS removed(%s))',
                array_to_string(rows_sql, ', '), array_to_string(columns_sql, ', '));
        END IF;
        movement_sources := array_append(movement_sources, old_rows_sql);
    END IF;
    IF in_mode IN ('replace','append') AND cardinality(rows_sql) > 0 THEN
        movement_sources := movement_sources || format('SELECT 1 AS _change, candidate.* FROM (VALUES %s) AS candidate(%s)',
            array_to_string(rows_sql, ', '), array_to_string(columns_sql, ', '));
    END IF;
    IF cardinality(movement_sources) > 0 THEN
        IF cardinality(key_projection) = 0 THEN
            key_projection := ARRAY['true AS _singleton'];
            lock_fields := ARRAY['k._singleton'];
        END IF;
        SELECT string_agg(i::text, ', ' ORDER BY i) INTO group_positions FROM generate_subscripts(key_projection, 1) i;
        EXECUTE format(
            'SELECT coalesce(jsonb_agg(to_jsonb(k)), ''[]''::jsonb), '
            'array_agg(DISTINCT pg_catalog.hash_record(ROW(%1$s)) ORDER BY pg_catalog.hash_record(ROW(%1$s))) '
            'FROM (SELECT %2$s FROM (%3$s) AS movement GROUP BY %4$s) AS k',
            array_to_string(lock_fields, ', '), array_to_string(key_projection || delta_fields, ', '),
            array_to_string(movement_sources, ' UNION ALL '), group_positions)
        INTO touched_keys, key_locks USING in_recorder;
        -- Sort the actual lock identifiers so even a hash collision preserves the order.
        FOREACH key_lock IN ARRAY coalesce(key_locks, '{}'::integer[]) LOOP
            PERFORM pg_advisory_xact_lock(hashtext(current_schema() || ':dimensions:' || in_type_id), key_lock);
        END LOOP;
    END IF;

    IF register_type.typ = 'md_info_register'
       AND register_type.register_periodicity <> 'recorder_position'
       AND in_mode IN ('replace', 'append')
       AND cardinality(rows_sql) > 0
    THEN
        IF cardinality(logical_key_columns_sql) = 0 THEN
            EXECUTE format(
                'SELECT max(source.%1$I)::text FROM (VALUES %2$s) AS source(%3$s) HAVING count(*) > 1',
                'rn$', array_to_string(rows_sql, ', '), array_to_string(columns_sql, ', ')
            ) INTO conflicting_row_number;
        ELSE
            EXECUTE format(
                'SELECT max(source.%1$I)::text FROM (VALUES %2$s) AS source(%3$s) '
                'GROUP BY %4$s HAVING count(*) > 1 ORDER BY min(source.%1$I) LIMIT 1',
                'rn$', array_to_string(rows_sql, ', '), array_to_string(columns_sql, ', '),
                array_to_string(logical_key_columns_sql, ', ')
            ) INTO conflicting_row_number;
        END IF;
        IF conflicting_row_number IS NOT NULL THEN
            RAISE EXCEPTION 'Record with these key fields exists: % (Information register; Line number: %)',
                register_type.type_name, conflicting_row_number;
        END IF;

        statement := format(
            'SELECT source.%1$I::text FROM (VALUES %2$s) AS source(%3$s) '
            'JOIN %4$I.%5$I AS target ON %6$s%7$s '
            'ORDER BY source.%1$I LIMIT 1',
            'rn$', array_to_string(rows_sql, ', '), array_to_string(columns_sql, ', '),
            current_schema(), register_type.type_name,
            CASE WHEN cardinality(logical_key_match_sql) = 0
                THEN 'true'
                ELSE array_to_string(logical_key_match_sql, ' AND ')
            END,
            CASE WHEN in_mode = 'replace' THEN format(
                ' WHERE target.%1$I IS DISTINCT FROM $1::%2$I.%3$I',
                recorder_field.field_name, current_schema(), recorder_field.field_type_name
            ) ELSE '' END
        );
        IF in_mode = 'replace' THEN
            EXECUTE statement INTO conflicting_row_number USING in_recorder;
        ELSE
            EXECUTE statement INTO conflicting_row_number;
        END IF;
        IF conflicting_row_number IS NOT NULL THEN
            RAISE EXCEPTION 'Record with these key fields exists: % (Information register; Line number: %)',
                register_type.type_name, conflicting_row_number;
        END IF;
    END IF;

    IF in_mode = 'replace' THEN
        EXECUTE format(
            'DELETE FROM %1$I.%2$I WHERE %3$I = $1::%1$I.%4$I',
            current_schema(), register_type.type_name, recorder_field.field_name, recorder_field.field_type_name
        ) USING in_recorder;
    END IF;
    IF in_mode IN ('replace', 'append') AND cardinality(rows_sql) > 0 THEN
        EXECUTE format(
            'INSERT INTO %I.%I (%s) VALUES %s',
            current_schema(), register_type.type_name, array_to_string(columns_sql, ', '), array_to_string(rows_sql, ', ')
        );
    ELSIF in_mode = 'delete' AND cardinality(rows_sql) > 0 THEN
        EXECUTE format(
            'DELETE FROM %1$I.%2$I AS target USING (VALUES %3$s) AS source(%4$s) '
            'WHERE target.%5$I = source.%5$I AND target.%6$I = source.%6$I',
            current_schema(), register_type.type_name, array_to_string(rows_sql, ', '),
            array_to_string(columns_sql, ', '), 'recorder$', 'rn$'
        );
    END IF;

    CALL a_call_rebuild_register_auxiliary(in_type_id, touched_keys);
    statement := format(
        'SELECT coalesce(jsonb_agg(%1$s ORDER BY target.%2$I), ''[]''::jsonb) FROM %3$I.%4$I AS target WHERE target.%5$I = $1::%3$I.%6$I',
        output_expr, 'rn$', current_schema(), register_type.type_name, recorder_field.field_name, recorder_field.field_type_name
    );
    EXECUTE statement INTO out_data USING in_recorder;
EXCEPTION WHEN others THEN
    out_data := '[]';
    CALL a_log_debug(result.msg, ctx.is_debug, 'SQL Error:' || SQLSTATE || '-' || SQLERRM);
    CALL a_log_error(result.msg, result.failed, SQLERRM);
END;
$$ LANGUAGE plpgsql;

DROP PROCEDURE IF EXISTS a_call_save_register_set CASCADE;
CREATE PROCEDURE a_call_save_register_set(
    IN ctx a_ctx,
    INOUT result a_result,
    IN in_recorder uuid,
    INOUT data anyarray,
    IN in_mode text
) AS
$$
DECLARE
    register_type record;
    input_json jsonb;
    output_json jsonb;
    output_expr text;
    field record;
    row_json jsonb;
    fields_sql text[];
    rows_sql text[] := '{}';
BEGIN
    IF result.failed THEN RETURN; END IF;
    SELECT tm.* INTO register_type
    FROM pg_type array_type
    JOIN pg_type element_type ON element_type.oid = array_type.typelem
    JOIN a_type_map tm ON tm.class_oid = element_type.typrelid
    WHERE array_type.oid = pg_typeof(data)::oid
      AND tm.t_typ = 't'
      AND tm.id ~ '^1[0-9a-f]{4}$'
      AND tm.typ IN ('md_info_register', 'md_accumulation_register', 'md_turnover_register');
    IF NOT FOUND THEN RAISE EXCEPTION 'Typed register-set write expects an array of a published recorder register composite'; END IF;
    IF data IS NULL OR coalesce(array_ndims(data), 1) <> 1 THEN
        RAISE EXCEPTION 'Register record set must be a one-dimensional non-null array';
    END IF;
    IF in_mode = 'delete' THEN
        SELECT 'jsonb_build_object(' || string_agg(
            format('%L, r.%I', field_id, field_name), ', ' ORDER BY attnum
        ) || ')'
        INTO output_expr
        FROM a_type_field_map
        WHERE owner_id = register_type.id
          AND field_name IN ('recorder$', 'rn$');
        IF output_expr IS NULL THEN
            RAISE EXCEPTION 'Typed register deletion requires recorder and row-number keys';
        END IF;
    ELSE
        output_expr := a_conf_full_json_expr(register_type.id, 'r', false);
    END IF;
    EXECUTE format(
        'SELECT coalesce(jsonb_agg(%s ORDER BY ordinality), ''[]''::jsonb) FROM unnest($1) WITH ORDINALITY AS r',
        output_expr
    ) INTO input_json USING data;
    CALL a_call_json_register_set(ctx, result, register_type.id, in_mode, in_recorder, input_json, output_json);
    IF result.failed THEN RETURN; END IF;
    FOR row_json IN SELECT value FROM jsonb_array_elements(output_json) LOOP
        fields_sql := '{}';
        FOR field IN SELECT * FROM a_type_field_map WHERE owner_id = register_type.id ORDER BY attnum LOOP
            fields_sql := fields_sql || a_conf_json_value_sql(
                'field', field.field_type_id, field.field_typ, row_json -> field.field_id
            );
        END LOOP;
        rows_sql := rows_sql || format(
            'ROW(%s)::%I.%I', array_to_string(fields_sql, ', '), current_schema(), register_type.type_name
        );
    END LOOP;
    EXECUTE format(
        'SELECT ARRAY[%s]::%I.%I[]', array_to_string(rows_sql, ', '), current_schema(), register_type.type_name
    ) INTO data;
END;
$$ LANGUAGE plpgsql;
