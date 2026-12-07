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
                signed_value := CASE WHEN kind = '5' THEN format('CASE WHEN source."is_debit$" THEN source.%1$I::numeric ELSE -(source.%1$I::numeric) END', field.field_name)
                                     ELSE format('source.%I::numeric', field.field_name) END;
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

-- The typed NULL argument selects the recorder domain of the published register.
-- Leader-only (PARALLEL RESTRICTED) because the EXCEPTION block uses a subtransaction on error,
-- while still allowing the enclosing query to plan parallel scans on register tables.
CREATE OR REPLACE FUNCTION a_register_recorder_value(in_recorder uuid, in_domain anyelement, in_required boolean)
RETURNS anyelement LANGUAGE plpgsql IMMUTABLE PARALLEL RESTRICTED AS $$
BEGIN
    IF in_recorder IS NULL AND in_required OR in_recorder <= '00000000-0000-0000-0000-00000000ffff'::uuid THEN
        RAISE EXCEPTION 'Register recorder must be a nonempty document reference';
    END IF;
    in_domain := in_recorder;
    RETURN in_domain;
EXCEPTION WHEN check_violation THEN
    RAISE EXCEPTION 'Register recorder does not match the published document type %', pg_typeof(in_domain)
        USING ERRCODE = 'check_violation';
END;
$$;

DROP PROCEDURE IF EXISTS a_call_json_register_set CASCADE;
CREATE PROCEDURE a_call_json_register_set(
    IN ctx a_ctx,
    INOUT result a_result,
    IN in_type_id text,
    IN in_mode text,
    IN in_recorder uuid,
    IN in_rows jsonb,
    INOUT out_data jsonb,
    IN in_params jsonb DEFAULT NULL,
    IN in_load_mode boolean DEFAULT false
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
    current_set_sql text;
    statement text;
    recorder_field record;
    recorder_table name;
    recorder_deleted boolean;
    duplicate_keys boolean;
    recorder_matches boolean;
    conflicting_row_number text;
    value_sql text;
    key_projection text[] := '{}';
    delta_fields text[] := '{}';
    group_positions text;
    movement_sources text[] := '{}';
    old_rows_sql text;
    main_rel text;
    column_list text;
    input_source text;
    candidate_source text;
    delete_source text;
    with_events boolean;
    guard_stack text;
    temp_token text;
    old_rel regclass;
    candidate_rel regclass;
    stored_rel regclass;
    snapshot_sql constant text := 'SELECT coalesce(jsonb_agg(to_jsonb(r) ORDER BY r."rn$"), ''[]''::jsonb) FROM %s r';
    old_snapshot jsonb;
    stored_snapshot jsonb;
    current_snapshot jsonb;
    original_keys jsonb;
    final_keys jsonb := '[]';
    before_ctx a_register_before_write_ctx;
    on_ctx a_register_on_write_ctx;
    trigger_name text;
    write_refused boolean := false;
    invalid_field text;
    candidate_count bigint;
    touched_keys jsonb := '[]';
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
    with_events := cardinality(register_type.before_write) > 0 OR cardinality(register_type.on_write) > 0;

    SELECT * INTO recorder_field
    FROM a_type_field_map
    WHERE owner_id = in_type_id AND field_name = 'recorder$';
    IF NOT FOUND THEN RAISE EXCEPTION 'Recorder field is absent from register'; END IF;
    EXECUTE format('SELECT a_register_recorder_value($1, NULL::%I.%I, true)', current_schema(), recorder_field.field_type_name)
        USING in_recorder;

    FOR field IN SELECT * FROM a_type_field_map WHERE owner_id = in_type_id ORDER BY attnum LOOP
        columns_sql := columns_sql || format('%I', field.field_name);
        field_ids := field_ids || field.field_id;
        IF field.field_typ = 'd' THEN
            key_projection := key_projection || format('movement.%I', field.field_name);
        ELSIF field.field_name = 'period$' AND register_type.typ = 'md_turnover_register' THEN
            key_projection := key_projection || format('date_trunc(''month'', movement.%1$I) AS %1$I', field.field_name);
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
    current_set_sql := format(
        'SELECT coalesce(jsonb_agg(%1$s ORDER BY target."rn$"), ''[]''::jsonb) FROM %2$I.%3$I AS target WHERE target."recorder$" = $1::%2$I.%4$I',
        a_conf_full_json_expr(in_type_id, 'target', false), current_schema(), register_type.type_name, recorder_field.field_type_name
    );
    IF in_mode = 'read' THEN
        EXECUTE current_set_sql INTO out_data USING in_recorder;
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
            'SELECT bool_and(source.%1$I IS NOT NULL AND source.%1$I = $1::%2$I.%3$I), EXISTS (SELECT 1 FROM (VALUES %4$s) AS duplicate(%5$s) GROUP BY %6$s HAVING count(*) > 1) '
            'FROM (VALUES %4$s) AS source(%5$s)',
            recorder_field.field_name, current_schema(), recorder_field.field_type_name,
            array_to_string(rows_sql, ', '), array_to_string(columns_sql, ', '), array_to_string(key_columns_sql, ', ')
        ) INTO recorder_matches, duplicate_keys USING in_recorder;
        IF coalesce(recorder_matches, false) IS FALSE THEN RAISE EXCEPTION 'Register row recorder is outside the requested scope'; END IF;
        IF duplicate_keys THEN RAISE EXCEPTION 'Duplicate recorder and row number in register set'; END IF;
    END IF;

    -- If deletion is already in flight, an initially visible recorder can vanish
    -- while the key-share lock waits. Take object locks before register locks.
    IF in_mode IN ('append','replace') AND (in_rows <> '[]'::jsonb OR cardinality(register_type.before_write)>0) THEN
        SELECT type_name INTO STRICT recorder_table FROM a_type_map WHERE id='1'||right(in_recorder::text,4);
        EXECUTE format('SELECT EXISTS(SELECT FROM %1$I.%2$I WHERE "ref$"=$1) AND
            NOT EXISTS(SELECT FROM %1$I.%2$I WHERE "ref$"=$1 FOR KEY SHARE)',current_schema(),recorder_table)
            INTO recorder_deleted USING in_recorder;
        IF recorder_deleted THEN
            CALL a_log_error(result.msg,result.failed,'The recorder was deleted by another session');
            RETURN;
        END IF;
    END IF;
    CALL a_lock_register_recorder(in_type_id,register_type.type_name,in_recorder,true);
    IF with_events THEN
        guard_stack := coalesce(current_setting('r1.recorder_register_write_stack', true), '');
        IF strpos(guard_stack, '|' || in_type_id || '|') > 0 THEN
            RAISE EXCEPTION 'Recursive write to the same recorder register is not allowed';
        END IF;
    END IF;
    IF in_mode = 'delete' AND in_rows = '[]' THEN
        EXECUTE current_set_sql INTO out_data USING in_recorder;
        RETURN;
    END IF;
    main_rel := format('%I.%I', current_schema(), register_type.type_name);
    column_list := array_to_string(columns_sql, ', ');
    IF cardinality(rows_sql) > 0 THEN
        input_source := format('(VALUES %s) AS source(%s)', array_to_string(rows_sql, ', '), column_list);
    END IF;
    IF in_mode IN ('replace', 'delete') THEN
        old_rows_sql := format('SELECT %s FROM %s WHERE "recorder$" = $1', column_list, main_rel);
        IF in_mode = 'delete' THEN
            old_rows_sql := old_rows_sql || format(' AND "rn$" IN (SELECT source."rn$" FROM %s)', input_source);
        END IF;
    END IF;
    IF with_events THEN
        PERFORM set_config('r1.recorder_register_write_stack', guard_stack || '|' || in_type_id || '|', true);
        temp_token := replace(gen_random_uuid()::text, '-', '');
        EXECUTE format('CREATE TEMP TABLE %I ON COMMIT DROP AS TABLE %s WITH NO DATA', 'a_rreg_old_' || temp_token, main_rel);
        EXECUTE format('CREATE TEMP TABLE %I ON COMMIT DROP AS TABLE %s WITH NO DATA', 'a_rreg_stored_' || temp_token, main_rel);
        old_rel := format('pg_temp.a_rreg_old_%s', temp_token)::regclass;
        stored_rel := format('pg_temp.a_rreg_stored_%s', temp_token)::regclass;
        IF old_rows_sql IS NOT NULL THEN
            EXECUTE format('INSERT INTO %s %s ORDER BY "rn$"', old_rel, old_rows_sql) USING in_recorder;
        END IF;
        EXECUTE format(snapshot_sql, old_rel) INTO old_snapshot;
        IF in_mode <> 'delete' THEN
            EXECUTE format('CREATE TEMP TABLE %I ON COMMIT DROP AS TABLE %s WITH NO DATA', 'a_rreg_candidate_' || temp_token, main_rel);
            candidate_rel := format('pg_temp.a_rreg_candidate_%s', temp_token)::regclass;
            IF input_source IS NOT NULL THEN
                EXECUTE format('INSERT INTO %s SELECT source.* FROM %s', candidate_rel, input_source);
            END IF;
        END IF;
        SELECT coalesce(jsonb_agg(jsonb_build_object('-14', value->'-14', '-12', value->'-12') ORDER BY ordinality), '[]')
        INTO original_keys FROM jsonb_array_elements(in_rows) WITH ORDINALITY;
        before_ctx := (in_mode, in_type_id, old_rel, candidate_rel, original_keys,
                       in_recorder, in_params, coalesce(in_load_mode, false))::a_register_before_write_ctx;
        FOREACH trigger_name IN ARRAY register_type.before_write LOOP
            IF trigger_name !~ '^event_[a-z][a-z0-9_$]*$' THEN RAISE EXCEPTION 'Invalid register BeforeWrite handler'; END IF;
            EXECUTE format('SELECT * FROM %I.a_register_before_write_trigger_dispatch($1,$2,$3,$4)', current_schema())
                INTO STRICT result USING trigger_name, ctx, result, before_ctx;
            EXECUTE format(snapshot_sql, old_rel) INTO current_snapshot;
            IF current_snapshot IS DISTINCT FROM old_snapshot THEN
                CALL a_log_error(result.msg, result.failed, 'BeforeWrite changed the old register snapshot');
            END IF;
            IF result.failed THEN
                write_refused := true;
                RAISE EXCEPTION USING ERRCODE = 'R1001', MESSAGE = 'Recorder register write refused';
            END IF;
        END LOOP;
        IF candidate_rel IS NOT NULL THEN
            IF register_type.typ = 'md_info_register' AND register_type.register_periodicity IN ('second','day','month','quarter','year') THEN
                EXECUTE format('UPDATE %s SET "period$" = date_trunc(%L, "period$")', candidate_rel, register_type.register_periodicity);
            END IF;
            EXECUTE format('SELECT count(*), CASE WHEN bool_or("recorder$" IS DISTINCT FROM $1) THEN %L '
                'WHEN count(DISTINCT "rn$") <> count(*) THEN %L WHEN bool_or("active$" IS NULL) THEN %L %s %s END FROM %s',
                'Register row recorder is outside the requested scope', 'Duplicate recorder and row number in register set',
                'Register active$ cannot be null',
                CASE WHEN '-13' = ANY(field_ids) THEN 'WHEN bool_or("period$" IS NULL) THEN ''Register period$ cannot be null''' ELSE '' END,
                CASE WHEN register_type.typ = 'md_accumulation_register' THEN 'WHEN bool_or("is_debit$" IS NULL) THEN ''Register is_debit$ cannot be null''' ELSE '' END,
                candidate_rel) INTO candidate_count, invalid_field USING in_recorder;
            IF invalid_field IS NOT NULL THEN RAISE EXCEPTION '%', invalid_field; END IF;
            IF candidate_count > 0 THEN candidate_source := format('%s AS source',candidate_rel); END IF;
            IF in_mode = 'append' AND candidate_count > 0 THEN
                EXECUTE format('SELECT EXISTS(SELECT FROM %s AS target JOIN %s USING ("recorder$", "rn$"))', main_rel, candidate_rel)
                    INTO duplicate_keys;
                IF duplicate_keys THEN RAISE EXCEPTION 'Duplicate recorder and row number in register set'; END IF;
            END IF;
        END IF;
        IF old_rows_sql IS NOT NULL THEN old_rows_sql := format('SELECT * FROM %s', old_rel); END IF;
        delete_source := format('%s AS source', old_rel);
    ELSE
        IF in_mode <> 'delete' THEN candidate_source := input_source; END IF;
        delete_source := input_source;
    END IF;
    IF old_rows_sql IS NOT NULL THEN
        movement_sources := array_append(movement_sources, format('SELECT -1 AS _change, previous.* FROM (%s) previous', old_rows_sql));
    END IF;
    IF candidate_source IS NOT NULL THEN
        movement_sources := array_append(movement_sources, format('SELECT 1 AS _change, source.* FROM %s', candidate_source));
    END IF;
    IF cardinality(movement_sources) > 0 THEN
        IF cardinality(key_projection) = 0 THEN
            key_projection := ARRAY['true AS _singleton'];
        END IF;
        SELECT string_agg(i::text, ', ' ORDER BY i) INTO group_positions FROM generate_subscripts(key_projection, 1) i;
        EXECUTE format(
            'SELECT coalesce(jsonb_agg(to_jsonb(k)), ''[]''::jsonb) FROM (SELECT %s FROM (%s) AS movement GROUP BY %s) AS k',
            array_to_string(key_projection || delta_fields, ', '), array_to_string(movement_sources, ' UNION ALL '), group_positions)
        INTO touched_keys USING in_recorder;
        CALL a_lock_written_dimensions(in_type_id,touched_keys);
    END IF;

    IF register_type.typ = 'md_info_register'
       AND register_type.register_periodicity <> 'recorder_position'
       AND candidate_source IS NOT NULL
    THEN
        EXECUTE format('SELECT max(source."rn$")::text FROM %s %s HAVING count(*) > 1 ORDER BY min(source."rn$") LIMIT 1',
            candidate_source, CASE WHEN cardinality(logical_key_columns_sql) > 0
                THEN 'GROUP BY ' || array_to_string(logical_key_columns_sql, ', ') ELSE '' END)
            INTO conflicting_row_number;
        IF conflicting_row_number IS NOT NULL THEN
            RAISE EXCEPTION 'Record with these key fields exists: % (Information register; Line number: %)',
                register_type.type_name, conflicting_row_number;
        END IF;

        statement := format(
            'SELECT source."rn$"::text FROM %s JOIN %s AS target ON %s%s ORDER BY source."rn$" LIMIT 1',
            candidate_source, main_rel,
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
    statement := NULL;
    IF candidate_source IS NOT NULL THEN
        statement := format('INSERT INTO %s AS target (%s) SELECT source.* FROM %s', main_rel, column_list, candidate_source);
    ELSIF in_mode = 'delete' THEN
        statement := format('DELETE FROM %s AS target USING %s WHERE target."recorder$" = source."recorder$" AND target."rn$" = source."rn$"',
            main_rel, delete_source);
    END IF;
    IF statement IS NOT NULL THEN
        IF with_events THEN
            statement := format('WITH written AS (%s RETURNING target.*) INSERT INTO %s SELECT * FROM written', statement, stored_rel);
        END IF;
        EXECUTE statement;
    END IF;

    IF with_events THEN
        EXECUTE format(snapshot_sql, stored_rel) INTO stored_snapshot;
        IF in_mode <> 'delete' THEN
            SELECT coalesce(jsonb_agg(jsonb_build_object('-14', value->'recorder$', '-12', value->'rn$') ORDER BY ordinality), '[]')
            INTO final_keys FROM jsonb_array_elements(stored_snapshot) WITH ORDINALITY;
        END IF;
    END IF;
    CALL a_call_rebuild_register_auxiliary(in_type_id, touched_keys);
    IF with_events THEN
        on_ctx := (in_mode, in_type_id, old_rel, stored_rel, original_keys, final_keys,
                   in_recorder, in_params, coalesce(in_load_mode, false))::a_register_on_write_ctx;
        FOREACH trigger_name IN ARRAY register_type.on_write LOOP
            IF trigger_name !~ '^event_[a-z][a-z0-9_$]*$' THEN RAISE EXCEPTION 'Invalid register OnWrite handler'; END IF;
            EXECUTE format('SELECT * FROM %I.a_register_on_write_trigger_dispatch($1,$2,$3,$4)', current_schema())
                INTO STRICT result USING trigger_name, ctx, result, on_ctx;
            EXECUTE format(snapshot_sql, old_rel) INTO current_snapshot;
            IF current_snapshot IS DISTINCT FROM old_snapshot THEN
                CALL a_log_error(result.msg, result.failed, 'OnWrite changed the old register snapshot');
            END IF;
            EXECUTE format(snapshot_sql, stored_rel) INTO current_snapshot;
            IF current_snapshot IS DISTINCT FROM stored_snapshot THEN
                CALL a_log_error(result.msg, result.failed, 'OnWrite changed the stored register snapshot');
            END IF;
            IF result.failed THEN
                write_refused := true;
                RAISE EXCEPTION USING ERRCODE = 'R1001', MESSAGE = 'Recorder register write refused';
            END IF;
        END LOOP;
        PERFORM set_config('r1.recorder_register_write_stack', guard_stack, true);
        EXECUTE format('DROP TABLE %s, %s', old_rel, stored_rel);
        IF candidate_rel IS NOT NULL THEN EXECUTE format('DROP TABLE %s', candidate_rel); END IF;
    END IF;
    EXECUTE current_set_sql INTO out_data USING in_recorder;
EXCEPTION WHEN serialization_failure OR deadlock_detected THEN
    RAISE;
WHEN SQLSTATE 'R1001' THEN
    out_data := '[]';
    IF NOT write_refused THEN
        CALL a_log_debug(result.msg, ctx.is_debug, 'SQL Error:' || SQLSTATE || '-' || SQLERRM);
        CALL a_log_error(result.msg, result.failed, SQLERRM);
    END IF;
WHEN others THEN
    out_data := '[]';
    CALL a_log_debug(result.msg, ctx.is_debug, 'SQL Error:' || SQLSTATE || '-' || SQLERRM);
    IF result.failed IS NOT TRUE THEN CALL a_log_error(result.msg, result.failed, SQLERRM); END IF;
END;
$$ LANGUAGE plpgsql;

DROP PROCEDURE IF EXISTS a_call_save_register_set CASCADE;
CREATE PROCEDURE a_call_save_register_set(
    IN ctx a_ctx,
    INOUT result a_result,
    IN in_recorder uuid,
    INOUT data anyarray,
    IN in_mode text,
    IN in_params jsonb DEFAULT NULL,
    IN in_load_mode boolean DEFAULT false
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
    CALL a_call_json_register_set(ctx, result, register_type.id, in_mode, in_recorder, input_json, output_json, in_params, in_load_mode);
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
REVOKE ALL ON PROCEDURE a_call_json_register_set(a_ctx,a_result,text,text,uuid,jsonb,jsonb,jsonb,boolean),
    a_call_save_register_set(a_ctx,a_result,uuid,anyarray,text,jsonb,boolean) FROM PUBLIC, r1_runtime;
