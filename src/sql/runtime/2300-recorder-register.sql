-- The last calculated balance is the opening of the month AFTER the requested
-- maximum month. Both an absent key and a stored all-zero row mean zero.
CREATE TABLE IF NOT EXISTS a_register_balance_options (
    type_id text PRIMARY KEY CHECK (type_id ~ '^1[0-9a-f]{4}$'),
    first_period timestamp,
    last_period timestamp,
    use_present boolean NOT NULL DEFAULT true,
    use_totals boolean NOT NULL DEFAULT true,
    changed_from timestamp,
    -- A suspended register can lose its balance table during republication
    -- even if no movement changed.
    needs_full_rebuild boolean NOT NULL DEFAULT false,
    CHECK (isfinite(first_period) AND first_period = date_trunc('month',first_period) AND first_period < timestamp '3999-11-01'),
    CHECK (isfinite(last_period) AND last_period = date_trunc('month',last_period) AND last_period < timestamp '3999-11-01'),
    CONSTRAINT balance_minimum_requires_maximum CHECK (first_period IS NULL OR last_period IS NOT NULL),
    CHECK (first_period <= last_period),
    CHECK (NOT use_totals OR changed_from IS NULL),
    CHECK (NOT use_totals OR NOT needs_full_rebuild)
);
REVOKE ALL ON TABLE a_register_balance_options FROM PUBLIC, r1_runtime;

-- Rebuild in chronological order. Each step reads exactly one preceding
-- balance and the intervening active movements. A restricted first month
-- needs an opening calculated from the full prefix.
CREATE OR REPLACE PROCEDURE a_rebuild_balance_range(
    in_type_id text, in_resume timestamp, in_stop_before timestamp, in_present boolean
) LANGUAGE plpgsql AS $rebuild$
DECLARE
    opt a_register_balance_options%ROWTYPE;
    main_table text;
    totals_table text;
    f record;
    dims text[] := '{}';
    amounts text[] := '{}';
    signed_amounts text[] := '{}';
    sums text[] := '{}';
    nonzero text[] := '{}';
    prev timestamp := in_resume;
    next_period timestamp;
    step_sql text;
BEGIN
    SELECT format('%I.%I',current_schema(),m.type_name), format('%I.%I',current_schema(),b.type_name)
    INTO STRICT main_table, totals_table
    FROM a_type_map m JOIN a_type_map b ON b.id='5'||right(m.id,4) AND b.t_typ='t'
    WHERE m.id=in_type_id AND m.t_typ='t' AND m.typ='md_accumulation_register' AND m.id ~ '^1[0-9a-f]{4}$';
    EXECUTE format('LOCK TABLE %s IN SHARE ROW EXCLUSIVE MODE',main_table);
    SELECT * INTO STRICT opt FROM a_register_balance_options WHERE type_id=in_type_id;
    IF NOT opt.use_totals THEN RAISE EXCEPTION 'Use of totals disabled'; END IF;
    FOR f IN SELECT * FROM a_type_field_map WHERE owner_id='5'||right(in_type_id,4) ORDER BY attnum LOOP
        IF f.field_typ='d' THEN
            dims := dims || format('%I',f.field_name);
        ELSIF f.field_typ='r' THEN
            amounts := amounts || format('%I',f.field_name);
            signed_amounts := signed_amounts || format(
                'CASE WHEN "is_debit$" THEN %1$I::numeric ELSE -(%1$I::numeric) END AS %1$I',f.field_name);
            sums := sums || format('sum(%I)',f.field_name);
            nonzero := nonzero || format('sum(%I) <> 0',f.field_name);
        END IF;
    END LOOP;
    IF cardinality(amounts)=0 THEN RAISE EXCEPTION 'Balance requires resources'; END IF;
    step_sql := format(
        'INSERT INTO %s ("period$", %s) SELECT $2, %s FROM ('
        'SELECT %s FROM %s WHERE "period$" = $1 UNION ALL '
        'SELECT %s FROM %s WHERE "active$" AND "period$" >= $1 AND ($2 = timestamp ''3999-11-01'' OR "period$" < $2)'
        ') AS parts %s HAVING %s',
        totals_table, array_to_string(dims||amounts,', '), array_to_string(dims||sums,', '),
        array_to_string(dims||amounts,', '), totals_table, array_to_string(dims||signed_amounts,', '), main_table,
        CASE WHEN cardinality(dims)=0 THEN '' ELSE 'GROUP BY '||array_to_string(dims,', ') END,
        array_to_string(nonzero,' OR '));
    IF prev IS NULL THEN
        IF opt.last_period IS NOT NULL THEN
            -- Find the earliest movement even if it is inactive.
            -- Only active movements contribute to monthly sums.
            EXECUTE format('SELECT date_trunc(''month'',min("period$")) FROM %s', main_table) INTO next_period;
            IF next_period IS NOT NULL THEN next_period := greatest(next_period,opt.first_period); END IF;
        END IF;
        prev := '-infinity';
    ELSE
        next_period := prev + interval '1 month';
    END IF;
    EXECUTE format('DELETE FROM %s WHERE "period$" > $1 AND "period$" < $2', totals_table)
        USING prev,coalesce(in_stop_before,CASE WHEN in_present THEN 'infinity'::timestamp ELSE timestamp '3999-11-01' END);
    WHILE next_period <= opt.last_period AND (in_stop_before IS NULL OR next_period < in_stop_before) LOOP
        EXECUTE step_sql USING prev,next_period;
        prev := next_period;
        next_period := next_period + interval '1 month';
    END LOOP;
    IF in_present AND opt.use_present THEN
        EXECUTE step_sql USING prev,timestamp '3999-11-01';
    END IF;
END $rebuild$;

CREATE OR REPLACE PROCEDURE a_recalculate_balance_periods(in_type_id text)
LANGUAGE plpgsql AS $recalculate$
BEGIN
    CALL a_rebuild_balance_range(in_type_id,NULL,NULL,true);
END $recalculate$;

-- Owner-side administration. Both limits describe calendar months; NULL
-- removes a limit (no monthly balances when the maximum is NULL).
CREATE OR REPLACE PROCEDURE a_set_register_balance_totals(
    in_type_id text, in_max_month timestamp, in_min_month timestamp DEFAULT NULL,
    in_use_present boolean DEFAULT true, in_use_totals boolean DEFAULT true
) LANGUAGE plpgsql AS $options$
DECLARE
    old_opt a_register_balance_options%ROWTYPE;
    first_ts timestamp := date_trunc('month',in_min_month);
    last_ts timestamp := date_trunc('month',in_max_month) + interval '1 month';
    main_table text;
    totals_table text;
    resume_ts timestamp;
BEGIN
    SELECT format('%I.%I',current_schema(),m.type_name),format('%I.%I',current_schema(),b.type_name)
    INTO STRICT main_table,totals_table
    FROM a_type_map m JOIN a_type_map b ON b.id='5'||right(m.id,4) AND b.t_typ='t'
    WHERE m.id=in_type_id AND m.t_typ='t' AND m.typ='md_accumulation_register' AND m.id ~ '^1[0-9a-f]{4}$';
    EXECUTE format('LOCK TABLE %s IN SHARE ROW EXCLUSIVE MODE',main_table);
    SELECT * INTO STRICT old_opt FROM a_register_balance_options WHERE type_id=in_type_id;
    IF NOT in_use_totals AND (first_ts IS DISTINCT FROM old_opt.first_period
        OR last_ts IS DISTINCT FROM old_opt.last_period OR in_use_present <> old_opt.use_present) THEN
        RAISE EXCEPTION 'Use of totals disabled';
    END IF;
    -- Both limits are openings. Equality denotes one calculated opening.
    IF first_ts IS NOT NULL AND (last_ts IS NULL OR first_ts > last_ts) THEN
        RAISE EXCEPTION 'The minimum period of calculated totals must be less than the maximum period!';
    END IF;
    UPDATE a_register_balance_options SET first_period=first_ts, last_period=last_ts,
        use_present=in_use_present, use_totals=in_use_totals,
        needs_full_rebuild=NOT in_use_totals AND needs_full_rebuild,
        changed_from=CASE WHEN NOT in_use_totals THEN changed_from END
    WHERE type_id=in_type_id;
    IF NOT in_use_totals THEN RETURN; END IF;
    IF old_opt.needs_full_rebuild THEN
        CALL a_recalculate_balance_periods(in_type_id);
        RETURN;
    END IF;
    IF old_opt.changed_from IS NULL AND first_ts IS DISTINCT FROM old_opt.first_period
        AND last_ts IS NOT DISTINCT FROM old_opt.last_period THEN
        IF old_opt.first_period IS NULL OR first_ts > old_opt.first_period THEN
            EXECUTE format('DELETE FROM %s WHERE "period$" < $1',totals_table) USING first_ts;
        ELSE
            CALL a_rebuild_balance_range(in_type_id,NULL,old_opt.first_period,false);
        END IF;
    ELSIF old_opt.changed_from IS NOT NULL OR first_ts IS DISTINCT FROM old_opt.first_period THEN
        IF first_ts IS NOT DISTINCT FROM old_opt.first_period AND last_ts IS NOT DISTINCT FROM old_opt.last_period
            AND (first_ts IS NULL OR old_opt.changed_from >= first_ts) THEN
            resume_ts := least(old_opt.changed_from,last_ts);
            IF last_ts IS NULL THEN resume_ts := NULL; END IF;
        END IF;
        CALL a_rebuild_balance_range(in_type_id,resume_ts,NULL,true);
        RETURN;
    END IF;
    IF last_ts IS DISTINCT FROM old_opt.last_period THEN
        IF last_ts IS NULL OR last_ts < old_opt.last_period THEN
            EXECUTE format('DELETE FROM %s WHERE "period$" < timestamp ''3999-11-01'' AND ($1 IS NULL OR "period$" > $1)',totals_table)
                USING last_ts;
        ELSE
            CALL a_rebuild_balance_range(in_type_id,old_opt.last_period,NULL,false);
        END IF;
    END IF;
    IF old_opt.use_present AND NOT in_use_present THEN
        EXECUTE format('DELETE FROM %s WHERE "period$"=timestamp ''3999-11-01''',totals_table);
    ELSIF NOT old_opt.use_present AND in_use_present THEN
        CALL a_rebuild_balance_range(in_type_id,last_ts,NULL,true);
    END IF;
END $options$;
REVOKE ALL ON PROCEDURE a_set_register_balance_totals(text,timestamp,timestamp,boolean,boolean),
    a_recalculate_balance_periods(text), a_rebuild_balance_range(text,timestamp,timestamp,boolean) FROM PUBLIC, r1_runtime;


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
    key_comparison text;
    assignments text[];
    changed text[];
    nonzero text[];
    next_fields text[];
    nonzero_totals text[];
    delta_cte text;
    touched_sql text;
    delta_sums text[];
    delta_nonzero text[];
    opt a_register_balance_options%ROWTYPE;
    changed_month timestamp;
    span interval;
    months integer;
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
      AND typ IN ('md_independent_info_register', 'md_info_register', 'md_accumulation_register', 'md_turnover_register', 'md_accounting_register');
    IF in_keys IS NULL THEN
        EXECUTE format('LOCK TABLE %I.%I IN SHARE ROW EXCLUSIVE MODE', current_schema(), register_type.type_name);
    END IF;

    IF register_type.typ = 'md_accounting_register' THEN
        -- Rebuild ED once, including when maintaining totals is disabled.
        -- In-key refresh is unavailable for accounting auxiliaries.
        CALL a_accounting_refresh_periods(in_type_id, NULL, NULL, 'metadata');
        RETURN;
    END IF;

    FOR aux IN SELECT * FROM a_type_map
        WHERE t_typ = 't' AND right(id, 4) = right(in_type_id, 4) AND left(id, 1) IN ('3','4','5','6')
        ORDER BY id
    LOOP
        kind := left(aux.id, 1);
        IF kind = '5' THEN
            IF in_keys IS NULL THEN
                INSERT INTO a_register_balance_options(type_id) VALUES(in_type_id) ON CONFLICT DO NOTHING;
                UPDATE a_register_balance_options SET needs_full_rebuild=true
                WHERE type_id=in_type_id AND NOT use_totals;
                IF FOUND THEN
                    -- The shadow may replace just the main table. Invalidate
                    -- any remaining balance rows as well as an empty new heap.
                    EXECUTE format('DELETE FROM %I.%I',current_schema(),aux.type_name);
                    CONTINUE;
                END IF;
                CALL a_recalculate_balance_periods(in_type_id);
                CONTINUE;
            END IF;
            SELECT * INTO STRICT opt FROM a_register_balance_options WHERE type_id=in_type_id;
            IF NOT opt.use_totals OR opt.last_period IS NOT NULL THEN
                SELECT date_trunc('month',min("period$")) INTO changed_month
                  FROM jsonb_to_recordset(in_keys) k("period$" timestamp);
            END IF;
            IF NOT opt.use_totals THEN
                UPDATE a_register_balance_options SET changed_from=least(changed_from,changed_month)
                WHERE type_id=in_type_id AND (changed_from IS NULL OR changed_from > changed_month);
                CONTINUE;
            END IF;
        END IF;
        is_slice := kind IN ('3','4');
        relation := format('%I.%I', current_schema(), aux.type_name);
        column_names := '{}'; select_fields := '{}'; dimensions := '{}'; groups := '{}';
        delta_sums := '{}'; delta_nonzero := '{}'; key_types := '{}';
        IF kind='5' THEN key_types := ARRAY['_write_zero boolean']; END IF;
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
            IF field.field_typ = 'd' OR (kind IN ('5','6') AND field.field_name = 'period$') THEN
                key_types := key_types || format('%I %I.%I', field.field_name, current_schema(), field.field_type_name);
            END IF;
            -- Use identical key semantics when reading movements, combining
            -- deltas with stored totals and removing an obsolete slice/turnover.
            key_comparison := '=';
            IF in_keys IS NOT NULL AND field.field_typ = 'd' THEN
                IF in_keys @> jsonb_build_array(jsonb_build_object(field.field_name, NULL)) THEN
                    key_comparison := 'IS NOT DISTINCT FROM';
                END IF;
                source_filter := source_filter || format('source.%1$I %2$s k.%1$I', field.field_name,key_comparison);
                target_filter := target_filter || format('stored.%1$I %2$s k.%1$I', field.field_name,key_comparison);
            END IF;

            IF is_slice OR field.field_typ = 'd' THEN
                select_fields := select_fields || format('source.%I', field.field_name);
            ELSIF field.field_name = 'period$' THEN
                bucket := CASE kind WHEN '5' THEN 'k."period$"' ELSE 'date_trunc(''month'', source."period$")' END;
                select_fields := select_fields || format('%s::%I.%I AS %I', bucket, current_schema(), field.field_type_name, field.field_name);
                IF kind = '6' THEN
                    next_fields := array_append(next_fields, 'k."period$"');
                    groups := array_append(groups, bucket);
                    IF in_keys IS NOT NULL THEN
                        source_filter := array_append(source_filter, 'source."period$" >= k."period$" AND source."period$" < k."period$" + interval ''1 month''');
                        target_filter := array_append(target_filter, 'stored."period$" = k."period$"');
                    END IF;
                ELSE
                    next_fields := array_append(next_fields, 'k."period$"');
                    target_filter := array_append(target_filter, 'stored."period$" = k."period$"');
                    source_filter := array_append(source_filter, '(k."period$" = timestamp ''3999-11-01'' OR source."period$" < k."period$")');
                END IF;
            ELSIF field.field_typ IN ('i','r') THEN
                signed_value := CASE WHEN kind = '5' THEN format('CASE WHEN source."is_debit$" THEN source.%1$I::numeric ELSE -(source.%1$I::numeric) END', field.field_name)
                                     ELSE format('source.%I::numeric', field.field_name) END;
                select_fields := select_fields || format('sum(%s)::%I.%I AS %I', signed_value, current_schema(), field.field_type_name, field.field_name);
                nonzero := nonzero || format('sum(%s) <> 0', signed_value);
                -- Deltas can exceed the resource domain even when the resulting total fits.
                key_types := key_types || format('%I numeric', field.field_name);
                delta_sums := delta_sums || format('sum(source.%1$I) AS %1$I',field.field_name);
                delta_nonzero := delta_nonzero || format('source.%I <> 0',field.field_name);
                next_fields := next_fields || format('coalesce(stored.%1$I::numeric, 0) + coalesce(k.%1$I, 0) AS %1$I', field.field_name);
                nonzero_totals := nonzero_totals || format('k.%I <> 0', field.field_name);
            END IF;

            IF field.field_typ = 'd' OR (NOT is_slice AND field.field_name = 'period$') THEN
                pk := pk || format('%I', field.field_name);
                pk_match := pk_match || format('d.%1$I %2$s stored.%1$I', field.field_name,key_comparison);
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
            IF kind='5' AND cardinality(nonzero_totals)=1 THEN
                -- Keep a balance that reaches zero. Full recalculation omits it.
                desired := format('SELECT %s FROM touched k LEFT JOIN %s AS stored ON %s WHERE k._apply',
                    array_to_string(next_fields, ', '), relation, array_to_string(target_filter, ' AND '));
            ELSIF NOT is_slice THEN
                delta_cte := format('next_totals AS MATERIALIZED (SELECT %s FROM touched k LEFT JOIN %s AS stored ON %s %s), ',
                    array_to_string(next_fields, ', '), relation, array_to_string(target_filter, ' AND '),
                    CASE WHEN kind='5' THEN 'WHERE k._apply OR stored."period$" IS NOT NULL' ELSE '' END);
                statement := format('SELECT %s FROM next_totals k WHERE %s',
                    array_to_string(column_names, ', '), array_to_string(nonzero_totals, ' AND '));
                IF kind='5' THEN
                    statement := statement || ' OR NOT (' || array_to_string(nonzero_totals, ' OR ') || ')';
                END IF;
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
            touched_sql := format('SELECT * FROM jsonb_to_recordset($1) AS typed(%s)',
                CASE WHEN cardinality(key_types) = 0 THEN '_singleton boolean' ELSE array_to_string(key_types, ', ') END);
            IF kind='5' THEN
                -- A change at two different instants can cancel at the same
                -- opening. Decide whether to write before combining the deltas.
                -- Use the actual bounds of both inputs. A timestamp series has a fixed
                -- estimate of 1000 rows even when only one month is affected.
                months := 0;
                IF opt.last_period IS NOT NULL THEN
                    span := age(opt.last_period,greatest(changed_month + interval '1 month',opt.first_period));
                    months := extract(year FROM span)::integer * 12 + extract(month FROM span)::integer + 1;
                END IF;
                touched_sql := format(
                    'SELECT %s, bool_or(source._write_zero OR %s) AS _apply FROM (%s LIMIT %s) source JOIN ('
                    'SELECT $2 - n * interval ''1 month'' AS bucket FROM generate_series(0,%s) n '
                    'UNION ALL SELECT timestamp ''3999-11-01'' WHERE $3) periods '
                    'ON periods.bucket > source."period$" OR periods.bucket = timestamp ''3999-11-01'' '
                    'GROUP BY %s',
                    array_to_string(dimensions || ARRAY['periods.bucket AS "period$"'] || delta_sums, ', '),
                    array_to_string(delta_nonzero, ' OR '),
                    touched_sql, jsonb_array_length(in_keys), months-1, array_to_string(dimensions || ARRAY['periods.bucket'], ', '));
            END IF;
            -- A stale slice winner and its replacement have different primary keys.
            statement := format(
                'WITH touched AS MATERIALIZED (%s), '
                '%sdesired AS MATERIALIZED (%s)'
                '%s '
                'INSERT INTO %s AS stored (%s) SELECT %s FROM desired ORDER BY %s ON CONFLICT (%s) %s',
                touched_sql, delta_cte, desired,
                CASE WHEN kind='5' THEN '' ELSE format(
                    ', removed AS (DELETE FROM %s AS stored USING touched k WHERE %s '
                    'AND NOT EXISTS (SELECT FROM desired d WHERE %s))',
                    relation, array_to_string(target_filter, ' AND '), array_to_string(pk_match, ' AND ')) END,
                relation, array_to_string(column_names, ', '), array_to_string(column_names, ', '), CASE WHEN is_slice AND cardinality(key_types) = 0 THEN column_names[1] ELSE array_to_string(pk, ', ') END, array_to_string(pk, ', '),
                CASE WHEN cardinality(assignments) = 0 THEN 'DO NOTHING' ELSE
                    'DO UPDATE SET ' || array_to_string(assignments, ', ') || ' WHERE ' || array_to_string(changed, ' OR ') END);
            EXECUTE statement USING in_keys,opt.last_period,opt.use_present;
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
-- Complete each recorder set, including its OnWrite and registrations,
-- before the configuration receives the next item.
DROP PROCEDURE IF EXISTS a_finish_register_set CASCADE;
CREATE PROCEDURE a_finish_register_set(
    IN ctx a_ctx, INOUT result a_result, IN in_type_id text, IN in_mode text,
    IN in_recorder uuid, IN in_params jsonb, IN in_load_mode boolean,
    IN previous_rows anyarray, IN persisted_rows anyarray, IN original_keys jsonb, IN touched_keys jsonb,
    INOUT memory_rows anyarray, IN in_partition integer, INOUT set_state jsonb
) LANGUAGE plpgsql AS $$
DECLARE
    final_keys jsonb:='[]';
    on_ctx a_register_on_write_ctx; handlers text[]; accounting boolean;
BEGIN
    SELECT on_write, typ='md_accounting_register' INTO STRICT handlers, accounting FROM a_type_map WHERE id=in_type_id;
    IF accounting THEN
        CALL a_accounting_apply_write(in_type_id,previous_rows,
            CASE WHEN in_mode='delete' THEN NULL ELSE persisted_rows END,in_partition);
    ELSE
        CALL a_call_rebuild_register_auxiliary(in_type_id,touched_keys);
    END IF;
    IF cardinality(handlers)=0 THEN RETURN; END IF;
    IF in_mode<>'delete' THEN
        SELECT coalesce(jsonb_agg(jsonb_build_object('-14',r."recorder$",'-12',r."rn$") ORDER BY r."rn$"),'[]')
        INTO final_keys FROM unnest(persisted_rows) r;
        -- Changes made by OnWrite affect only the caller's in-memory replacement.
        IF in_mode='replace' OR accounting THEN memory_rows:=persisted_rows; END IF;
    END IF;
    on_ctx:=(in_mode,in_type_id,original_keys,final_keys,in_recorder,in_params,coalesce(in_load_mode,false),set_state);
    CALL a_register_after_handlers(ctx,result,on_ctx,handlers,previous_rows,persisted_rows,memory_rows);
    set_state:=on_ctx.write_state;
END $$;
REVOKE ALL ON PROCEDURE a_finish_register_set(a_ctx,a_result,text,text,uuid,jsonb,boolean,anyarray,anyarray,jsonb,jsonb,anyarray,integer,jsonb)
    FROM PUBLIC,r1_runtime;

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
DECLARE set_state jsonb:='{}';
BEGIN
    CALL a_write_register_set_with_state(ctx,result,in_type_id,in_mode,in_recorder,in_rows,out_data,in_params,in_load_mode,set_state);
END;
$$ LANGUAGE plpgsql;

DROP PROCEDURE IF EXISTS a_write_register_set_with_state CASCADE;
CREATE PROCEDURE a_write_register_set_with_state(
    IN ctx a_ctx,
    INOUT result a_result,
    IN in_type_id text,
    IN in_mode text,
    IN in_recorder uuid,
    IN in_rows jsonb,
    INOUT out_data jsonb,
    IN in_params jsonb,
    IN in_load_mode boolean,
    INOUT set_state jsonb
) AS
$$
DECLARE tab regclass; reply record;
BEGIN
    out_data:='[]';
    IF result.failed THEN RETURN; END IF;
    SELECT class_oid INTO tab FROM a_type_map
        WHERE id=in_type_id AND t_typ='t' AND left(id,1)='1' AND typ IN ('md_info_register','md_accumulation_register','md_turnover_register','md_accounting_register');
    IF tab IS NULL THEN
        CALL a_log_error(result.msg,result.failed,'Expected a published recorder-owned register');
        RETURN;
    END IF;
    IF jsonb_typeof(set_state) IS DISTINCT FROM 'object' THEN
        RAISE EXCEPTION 'Invalid register write state';
    END IF;
    -- Resolve the physical composite once. PL/pgSQL specializes the body per array type.
    EXECUTE format('CALL %I.a_typed_register_set(ARRAY[]::%s[],$1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',current_schema(),tab)
        INTO STRICT reply USING ctx,result,in_type_id,in_mode,in_recorder,in_rows,out_data,in_params,in_load_mode,set_state;
    result:=reply.result;
    out_data:=reply.out_data;
    IF NOT result.failed THEN set_state:=reply.set_state; END IF;
END;
$$ LANGUAGE plpgsql;
REVOKE ALL ON PROCEDURE a_write_register_set_with_state(a_ctx,a_result,text,text,uuid,jsonb,jsonb,jsonb,boolean,jsonb) FROM PUBLIC,r1_runtime;

DROP PROCEDURE IF EXISTS a_typed_register_set CASCADE;
CREATE PROCEDURE a_typed_register_set(
    IN empty_rows anyarray,
    IN ctx a_ctx,
    INOUT result a_result,
    IN in_type_id text,
    IN in_mode text,
    IN in_recorder uuid,
    IN in_rows jsonb,
    INOUT out_data jsonb,
    IN in_params jsonb,
    IN in_load_mode boolean,
    INOUT set_state jsonb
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
    logical_ids bigint[];
    current_set_sql text;
    set_visible boolean;
    statement text;
    recorder_field record;
    recorder_table name;
    recorder_seen boolean := false;
    recorder_locked boolean := false;
    duplicate_keys boolean;
    blank_period boolean;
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
    previous_rows empty_rows%TYPE;
    proposed_rows empty_rows%TYPE;
    persisted_rows empty_rows%TYPE:=empty_rows;
    accounting_set boolean;
    unrestricted boolean := false;
    partition_id integer := 0;
    keep_positions boolean;
    local_rows jsonb;
    memory_rows empty_rows%TYPE;
    adjustment_max integer;
    slot_columns text[] := '{}';
    mixed_activity boolean;
    adjustment_value numeric;
    old_snapshot jsonb;
    original_keys jsonb;
    before_ctx a_register_before_write_ctx;
    write_refused boolean := false;
    invalid_field text;
    dimension_checks text := '';
    empty_dimension text;
    candidate_count bigint;
    touched_keys jsonb := '[]';
BEGIN
    out_data := '[]';
    IF result.failed THEN RETURN; END IF;
    IF in_mode <> 'read' THEN CALL a_exchange_barrier(); END IF;
    SELECT * INTO register_type
    FROM a_type_map
    WHERE id = in_type_id
      AND t_typ = 't'
      AND id ~ '^1[0-9a-f]{4}$'
      AND typ IN ('md_info_register', 'md_accumulation_register', 'md_turnover_register', 'md_accounting_register');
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
    with_events := cardinality(register_type.before_write) > 0 OR cardinality(register_type.on_write) > 0
        OR EXISTS(SELECT FROM a_exchange_plan_content WHERE target_type_id=in_type_id);

    SELECT * INTO recorder_field
    FROM a_type_field_map
    WHERE owner_id = in_type_id AND field_name = 'recorder$';
    IF NOT FOUND THEN RAISE EXCEPTION 'Recorder field is absent from register'; END IF;
    EXECUTE format('SELECT a_register_recorder_value($1, NULL::%I.%I, true)', current_schema(), recorder_field.field_type_name)
        USING in_recorder;

    FOR field IN SELECT * FROM a_type_field_map WHERE owner_id = in_type_id ORDER BY attnum LOOP
        columns_sql := columns_sql || format('%I', field.field_name);
        field_ids := field_ids || field.field_id;
        IF field.deny_incomplete_values AND in_mode<>'delete' AND in_load_mode IS NOT TRUE THEN
            dimension_checks := dimension_checks || a_register_dimension_clause(
                field.field_type_typ,field.field_type_id,field.field_name);
        END IF;
        IF field.field_typ = 'd' OR (register_type.typ='md_accumulation_register' AND field.field_name='period$')
           OR (register_type.typ='md_accounting_register' AND field.field_name IN ('account$','account_dr$','account_cr$')) THEN
            key_projection := key_projection || format('movement.%I', field.field_name);
        ELSIF field.field_name = 'period$' AND register_type.typ='md_turnover_register' THEN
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
    IF register_type.typ='md_accounting_register' THEN
        SELECT unfiltered_totals IS NOT NULL INTO STRICT unrestricted
        FROM a_accounting_register_options WHERE type_id=in_type_id;
    END IF;
    IF register_type.typ='md_accounting_register' AND in_params ? 'lock_for_update'
        AND jsonb_typeof(in_params->'lock_for_update') <> 'boolean' THEN
        RAISE EXCEPTION 'Accounting lock_for_update must be boolean';
    END IF;
    IF in_mode = 'read' THEN
        IF register_type.typ='md_accounting_register' THEN
            -- Two record-set readers are compatible. A replace on this
            -- recorder (including an initial write) must be observed whole.
            PERFORM a_tx_lock_pair(hashtext(current_schema() || ':recorder:' || in_type_id),
                                   hashtext(in_recorder::text), true);
        END IF;
        IF register_type.typ='md_accounting_register' AND NOT unrestricted THEN
            EXECUTE 'SELECT jsonb_array_length(q.items)=a_accounting_visible_count($2,$3,$1,NULL), '
                || 'CASE WHEN $4 THEN a_accounting_with_keys($3,q.items,true) ELSE q.items END '
                || 'FROM (' || current_set_sql || ') q(items)'
                INTO set_visible,out_data
                USING in_recorder,ctx,in_type_id,in_params->'include_accounting_keys'='true';
            IF set_visible IS NOT TRUE THEN
                RAISE EXCEPTION 'Accounting register access denied' USING ERRCODE='42501';
            END IF;
        ELSE
            EXECUTE current_set_sql INTO out_data USING in_recorder;
            IF unrestricted AND in_params->'include_accounting_keys'='true' THEN
                out_data := a_accounting_with_keys(in_type_id,out_data,true);
            END IF;
        END IF;
        RETURN;
    END IF;

    accounting_set := register_type.typ = 'md_accounting_register' AND in_mode IN ('replace', 'append');
    keep_positions := accounting_set AND coalesce(cardinality(register_type.before_write),0)>0;
    IF accounting_set THEN
        CALL a_accounting_validate_input(in_type_id, in_rows);
        SELECT a_accounting_sparse_columns(to_jsonb(b)) INTO STRICT slot_columns
          FROM a_accounting_register_binding b WHERE b.type_id=in_type_id;
    END IF;
    IF register_type.typ='md_accounting_register' AND '-23'=ANY(field_ids) THEN
        SELECT power(10,period_adjustment_length)::integer - 1 INTO STRICT adjustment_max
        FROM a_accounting_register_binding WHERE type_id=in_type_id AND period_adjustment_length BETWEEN 1 AND 3;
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
        ELSIF (in_mode='replace' OR accounting_set) AND in_load_mode IS NOT TRUE AND input_row->'-14'='null'::jsonb THEN
            -- A typed empty UUID has a document type. A bare JSON null does not.
            RAISE EXCEPTION 'Register row recorder is outside the requested scope';
        END IF;
        -- Apply the record qualifier on assignment, before the candidate is visible to BeforeWrite.
        -- The post-handler range check also covers direct SQL changes to the candidate.
        IF adjustment_max IS NOT NULL AND jsonb_typeof(input_row->'-23')='number' THEN
            adjustment_value := trunc((input_row->>'-23')::numeric);
            IF adjustment_value NOT BETWEEN 0 AND adjustment_max THEN adjustment_value := adjustment_max; END IF;
            input_row := jsonb_set(input_row,'{-23}',to_jsonb(adjustment_value::integer));
        END IF;
        values_sql := '{}';
        FOR field IN SELECT * FROM a_type_field_map WHERE owner_id = in_type_id ORDER BY attnum LOOP
            value_sql := a_conf_json_value_sql(
                'field', field.field_type_id, field.field_typ, input_row -> field.field_id
            );
            IF accounting_set AND NOT keep_positions AND field.field_name='rn$' THEN
                -- A fresh record has LineNumber=0. Without a BeforeWrite
                -- handler we can assign its ordinal while building the set.
                value_sql := (cardinality(rows_sql)+1)::text;
            END IF;
            -- Keep a missing slot sparse even in the candidate array. The
            -- kind and value are checked together after BeforeWrite.
            IF field.field_name = ANY(slot_columns) AND input_row->field.field_id = 'null'::jsonb THEN
                value_sql := format('NULL::%I.%I', current_schema(), field.field_type_name);
            END IF;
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
        IF NOT coalesce(recorder_matches, false) THEN
            IF in_mode <> 'replace' AND NOT accounting_set AND (in_load_mode IS NOT TRUE OR in_mode <> 'append') THEN
                RAISE EXCEPTION 'Register row recorder is outside the requested scope';
            END IF;
            -- Apply the recorder filter to the typed array even without handlers or a plan.
            with_events := true;
        END IF;
        IF NOT accounting_set AND duplicate_keys THEN RAISE EXCEPTION 'Duplicate recorder and row number in register set'; END IF;
    END IF;

    -- Lock the set even when it is empty or outside a plan. Only ordinary
    -- writes take a shared lock on the document identity.
    CALL a_exchange_write_keys(in_type_id,ARRAY[jsonb_build_object('-14',in_recorder)],in_load_mode);
    IF register_type.typ='md_accounting_register' THEN
        CALL a_accounting_lock_dependencies(in_type_id,true);
    END IF;
    -- Pin existing documents. Accounting sets also accept a well-typed
    -- reference to an absent document, including outside exchange loads.
    IF in_load_mode IS NOT TRUE AND in_mode IN ('append','replace')
       AND (in_rows <> '[]'::jsonb OR cardinality(register_type.before_write)>0) THEN
        SELECT type_name INTO STRICT recorder_table FROM a_type_map WHERE id='1'||right(in_recorder::text,4);
        EXECUTE format('SELECT EXISTS(SELECT FROM %1$I.%2$I WHERE "ref$"=$1),
            EXISTS(SELECT FROM %1$I.%2$I WHERE "ref$"=$1 FOR KEY SHARE)',current_schema(),recorder_table)
            INTO recorder_seen, recorder_locked USING in_recorder;
        IF recorder_seen AND NOT recorder_locked THEN
            CALL a_log_error(result.msg,result.failed,'The recorder was deleted by another session');
            RETURN;
        END IF;
        IF NOT accounting_set AND in_rows <> '[]'::jsonb AND NOT recorder_locked THEN
            CALL a_log_error(result.msg,result.failed,'The recorder was deleted or does not exist');
            RETURN;
        END IF;
    END IF;
    CALL a_lock_register_recorder(in_type_id,register_type.type_name,in_recorder,true);
    IF register_type.typ='md_accounting_register' AND NOT unrestricted THEN
        -- A first write has no previous set to read. A replacement, append
        -- or deletion must not consume hidden records, even during a load.
        EXECUTE format('SELECT count(*)=a_accounting_visible_count($2,$3,$1,NULL)
            FROM %I.%I WHERE "recorder$"=$1',current_schema(),register_type.type_name)
            INTO set_visible USING in_recorder,ctx,in_type_id;
        IF set_visible IS NOT TRUE THEN
            IF in_mode='append' AND in_load_mode IS TRUE THEN
                RAISE EXCEPTION 'This action cannot be performed during data loading: append (%)', register_type.type_name;
            END IF;
            RAISE EXCEPTION 'Accounting register access denied' USING ERRCODE='42501';
        END IF;
    ELSIF NOT accounting_set AND in_mode='replace' AND EXISTS (
        SELECT FROM a_accounting_document_binding b
        WHERE b.type_id='1'||right(in_recorder::text,4) AND (b.rules->'registers') ? in_type_id
    ) THEN
        -- The caller replaces the whole managed set, including inactive rows.
        -- Compare under the recorder lock, before any row can be removed.
        EXECUTE format('SELECT count(*) FROM %I.%I WHERE "recorder$"=$1',current_schema(),register_type.type_name)
            INTO candidate_count USING in_recorder;
        IF candidate_count>0 AND (SELECT row_count FROM a_execute_rls_list_query(
            format('SELECT count(*)::integer,NULL::jsonb FROM %I.%I WHERE "recorder$"=$1',
                   current_schema(),register_type.type_name),in_recorder,current_schema())) IS DISTINCT FROM candidate_count THEN
            RAISE EXCEPTION 'Posting register access denied' USING ERRCODE='42501';
        END IF;
    END IF;
    -- A loading event may perform another write to this same register.
    IF with_events AND in_load_mode IS NOT TRUE THEN
        guard_stack := coalesce(current_setting('r1.recorder_register_write_stack', true), '');
        IF strpos(guard_stack, '|' || in_type_id || '|') > 0 THEN
            RAISE EXCEPTION 'Recursive write to the same recorder register is not allowed';
        END IF;
    END IF;
    IF in_mode = 'delete' AND in_rows = '[]' THEN
        EXECUTE current_set_sql INTO out_data USING in_recorder;
        RETURN;
    END IF;
    CALL a_exchange_begin_scope(ctx,in_type_id,in_load_mode,jsonb_build_object('-14',in_recorder));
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
        IF guard_stack IS NOT NULL THEN
            PERFORM set_config('r1.recorder_register_write_stack', guard_stack || '|' || in_type_id || '|', true);
        END IF;
        previous_rows:=empty_rows;
        IF old_rows_sql IS NOT NULL THEN
            EXECUTE format('SELECT ARRAY(SELECT o::%s FROM (%s) o ORDER BY o."rn$")',main_rel,old_rows_sql)
                INTO previous_rows USING in_recorder;
        END IF;
        IF in_mode<>'delete' THEN
            proposed_rows:=empty_rows;
            IF input_source IS NOT NULL THEN
                EXECUTE format('SELECT ARRAY(SELECT source::%s FROM %s)',main_rel,input_source) INTO proposed_rows;
            END IF;
        END IF;
        SELECT coalesce(jsonb_agg(jsonb_build_object('-14', value->'-14', '-12', value->'-12') ORDER BY ordinality), '[]')
        INTO original_keys FROM jsonb_array_elements(in_rows) WITH ORDINALITY;
        before_ctx := (in_mode, in_type_id, original_keys,
                       in_recorder, in_params, coalesce(in_load_mode, false),set_state)::a_register_before_write_ctx;
        CALL a_register_before_handlers(ctx,result,before_ctx,register_type.before_write,previous_rows,proposed_rows,in_mode='delete');
        IF result.failed THEN
            write_refused:=true;
            RAISE EXCEPTION USING ERRCODE='R1001', MESSAGE='Recorder register write refused';
        END IF;
        IF proposed_rows IS NOT NULL THEN
            -- The filter wins only after BeforeWrite. Keep untyped NULL
            -- invalid on an ordinary write, including one set by a handler.
            IF (NOT recorder_matches OR cardinality(register_type.before_write)>0)
               AND (in_load_mode IS TRUE OR in_mode='replace' OR accounting_set) THEN
                proposed_rows:=ARRAY(SELECT CASE WHEN r."recorder$" IS DISTINCT FROM in_recorder
                    AND (in_load_mode IS TRUE OR r."recorder$" IS NOT NULL)
                    THEN jsonb_populate_record(r,jsonb_build_object('recorder$',in_recorder)) ELSE r END
                    FROM unnest(proposed_rows) r);
            END IF;
            IF keep_positions THEN
                -- The ordinal, independent of any incoming line numbers, is authoritative.
                proposed_rows:=ARRAY(SELECT jsonb_populate_record(proposed_rows[i],jsonb_build_object('rn$',i))
                    FROM generate_subscripts(proposed_rows,1) i ORDER BY i);
            END IF;
            IF register_type.typ='md_info_register' AND register_type.register_periodicity IN ('second','day','month','quarter','year') THEN
                proposed_rows:=ARRAY(SELECT jsonb_populate_record(r,jsonb_build_object('period$',date_trunc(register_type.register_periodicity,r."period$")))
                    FROM unnest(proposed_rows) r);
            END IF;
            EXECUTE format('SELECT count(*), CASE WHEN bool_or("recorder$" IS DISTINCT FROM $1) THEN %L '
                'WHEN count(DISTINCT "rn$") <> count(*) THEN %L WHEN bool_or("active$" IS NULL) THEN %L %s %s END FROM %s',
                'Register row recorder is outside the requested scope', 'Duplicate recorder and row number in register set',
                'Register active$ cannot be null',
                CASE WHEN '-13' = ANY(field_ids) THEN 'WHEN bool_or("period$" IS NULL) THEN ''Register period$ cannot be null''' ELSE '' END,
                CASE WHEN register_type.typ = 'md_accumulation_register' THEN 'WHEN bool_or("is_debit$" IS NULL) THEN ''Register is_debit$ cannot be null''' ELSE '' END,
                'unnest($2)') INTO candidate_count, invalid_field USING in_recorder,proposed_rows;
            IF invalid_field IS NOT NULL THEN RAISE EXCEPTION '%', invalid_field; END IF;
            IF candidate_count > 0 AND NOT coalesce(in_load_mode, false) THEN
                -- BeforeWrite can create a row or change the recorder's existence.
                IF recorder_table IS NULL THEN
                    SELECT type_name INTO STRICT recorder_table FROM a_type_map WHERE id='1'||right(in_recorder::text,4);
                END IF;
                EXECUTE format('SELECT EXISTS(SELECT FROM %1$I.%2$I WHERE "ref$"=$1 FOR KEY SHARE)', current_schema(), recorder_table)
                    INTO recorder_locked USING in_recorder;
                IF NOT recorder_locked AND NOT accounting_set THEN
                    CALL a_log_error(result.msg, result.failed, 'The recorder was deleted or does not exist');
                    write_refused := true;
                    RAISE EXCEPTION USING ERRCODE = 'R1001', MESSAGE = 'Recorder register write refused';
                END IF;
            END IF;
            IF candidate_count>0 THEN candidate_source:='unnest($3) AS source'; END IF;
            IF in_mode = 'append' AND candidate_count > 0 AND in_load_mode IS NOT TRUE
               AND register_type.typ <> 'md_accounting_register' THEN
                EXECUTE format('SELECT EXISTS(SELECT FROM %s AS target JOIN unnest($1) r USING ("recorder$", "rn$"))',main_rel)
                    INTO duplicate_keys USING proposed_rows;
                IF duplicate_keys THEN RAISE EXCEPTION 'Duplicate recorder and row number in register set'; END IF;
            END IF;
        END IF;
        IF old_rows_sql IS NOT NULL THEN
            IF in_load_mode AND cardinality(register_type.before_write)>0 THEN
                -- A second set written in BeforeWrite may have touched
                -- different dates or dimensions for this same recorder.
                EXECUTE format('SELECT ARRAY(SELECT o::%s FROM (%s) o ORDER BY o."rn$")',main_rel,old_rows_sql)
                    INTO previous_rows USING in_recorder;
            END IF;
            old_rows_sql:='SELECT * FROM unnest($2)';
        END IF;
        delete_source:='unnest($2) AS source';
        IF EXISTS(SELECT FROM a_exchange_plan_content WHERE target_type_id=in_type_id) THEN
            old_snapshot:=to_jsonb(previous_rows);
        END IF;
    ELSE
        IF register_type.typ = 'md_accounting_register' THEN
            IF old_rows_sql IS NOT NULL THEN
                EXECUTE format('SELECT ARRAY(SELECT o::%s FROM (%s) o ORDER BY o."rn$")',main_rel,old_rows_sql)
                    INTO previous_rows USING in_recorder;
                old_rows_sql:='SELECT * FROM unnest($2)';
            END IF;
            IF in_mode<>'delete' AND input_source IS NOT NULL THEN
                EXECUTE format('SELECT ARRAY(SELECT source::%s FROM %s)',main_rel,input_source) INTO proposed_rows;
                candidate_source:='unnest($3) AS source';
            END IF;
        ELSIF in_mode <> 'delete' THEN
            candidate_source := input_source;
        END IF;
        delete_source := input_source;
    END IF;
    -- Loading rejects an append after BeforeWrite, even for an empty set.
    -- A replacement affects only this recorder.
    IF in_load_mode IS TRUE AND in_mode = 'append' THEN
        RAISE EXCEPTION 'This action cannot be performed during data loading: append (%)', register_type.type_name;
    END IF;
    -- One scan for all required dimensions, including the direct VALUES
    -- path. A rejected replacement must not touch prior rows or totals.
    IF candidate_source IS NOT NULL AND dimension_checks <> '' THEN
        EXECUTE format('SELECT missing FROM (SELECT source."rn$", CASE %s END AS missing FROM %s) checked '
            'WHERE missing IS NOT NULL ORDER BY "rn$" LIMIT 1',dimension_checks,candidate_source)
            INTO empty_dimension USING in_recorder,previous_rows,proposed_rows;
        IF empty_dimension IS NOT NULL THEN
            RAISE EXCEPTION 'Register %.% cannot be empty', register_type.type_name,empty_dimension USING ERRCODE='23514';
        END IF;
    END IF;
    -- Blank periods can be loaded in periodic information registers.
    -- Accumulation registers (balances and turnovers) check the final rows.
    IF in_load_mode IS TRUE AND candidate_source IS NOT NULL
       AND register_type.typ IN ('md_accumulation_register','md_turnover_register') THEN
        EXECUTE format('SELECT EXISTS(SELECT FROM %s WHERE source."period$"=timestamp ''0001-01-01'')',
            candidate_source) INTO blank_period USING in_recorder,previous_rows,proposed_rows;
        IF blank_period THEN RAISE EXCEPTION 'Period cannot be empty: %',register_type.type_name; END IF;
    END IF;
    IF register_type.typ='md_accounting_register' THEN
        IF NOT unrestricted AND proposed_rows IS NOT NULL THEN
            PERFORM a_accounting_check_accounts(ctx,in_type_id,proposed_rows);
        END IF;
        CALL a_accounting_save_keys(in_type_id,CASE WHEN in_mode='append' THEN NULL ELSE previous_rows END,
            proposed_rows,in_load_mode IS TRUE,in_params->'accounting_dimensions');
        IF proposed_rows IS NOT NULL THEN
            IF in_mode='append' THEN
                EXECUTE format('SELECT ARRAY(SELECT jsonb_populate_record(r,jsonb_build_object(''rn$'',
                    row_number() OVER (ORDER BY r."rn$") + (SELECT coalesce(max("rn$"),0) FROM %s WHERE "recorder$"=$1)))
                    FROM unnest($2) r ORDER BY r."rn$")',main_rel) INTO proposed_rows USING in_recorder,proposed_rows;
                EXECUTE format(
                    'SELECT EXISTS (SELECT FROM %s r WHERE r."active$" IS DISTINCT FROM '
                    '(SELECT "active$" FROM %s WHERE "recorder$"=$1 LIMIT 1) '
                    'AND EXISTS (SELECT FROM %s WHERE "recorder$"=$1))',
                    'unnest($2)', main_rel, main_rel)
                    INTO mixed_activity USING in_recorder,proposed_rows;
                IF mixed_activity THEN RAISE EXCEPTION 'The Active flags of the records do not match'; END IF;
            END IF;
            CALL a_accounting_validate_and_normalize_rows(in_type_id,proposed_rows,in_load_mode IS TRUE);
        END IF;
    END IF;
    IF old_rows_sql IS NOT NULL THEN
        movement_sources := array_append(movement_sources, format('SELECT -1 AS _change, previous.* FROM (%s) previous', old_rows_sql));
    END IF;
    IF candidate_source IS NOT NULL THEN
        movement_sources := array_append(movement_sources, format('SELECT 1 AS _change, source.* FROM %s', candidate_source));
    END IF;
    IF cardinality(movement_sources) > 0 THEN
        IF register_type.typ='md_accumulation_register' THEN
            -- A new set or a cleared set touches every active key, even at
            -- zero. When both sets exist, only nonzero changes per instant
            -- and dimensions create balances. Check set presence across all
            -- groups, including inactive rows, without rereading the register.
            delta_fields := array_append(delta_fields,
                'bool_or(movement."active$") AND min(min(movement._change)) OVER () '
                '= max(max(movement._change)) OVER () AS _write_zero');
        END IF;
        IF cardinality(key_projection) = 0 THEN
            key_projection := ARRAY['true AS _singleton'];
        END IF;
        SELECT string_agg(i::text, ', ' ORDER BY i) INTO group_positions FROM generate_subscripts(key_projection, 1) i;
        EXECUTE format(
            'SELECT coalesce(jsonb_agg(to_jsonb(k)), ''[]''::jsonb) FROM (SELECT %s FROM (%s) AS movement GROUP BY %s) AS k',
            array_to_string(key_projection || delta_fields, ', '), array_to_string(movement_sources, ' UNION ALL '), group_positions)
        INTO touched_keys USING in_recorder,previous_rows,proposed_rows;
        IF register_type.typ='md_info_register' AND register_type.register_periodicity<>'recorder_position' THEN
            EXECUTE format('SELECT array_agg(DISTINCT a_tx_key(38,$5,
                a_exchange_logical_key($4,to_jsonb(movement)))) FROM (%s) movement',
                    array_to_string(movement_sources,' UNION ALL ')) INTO logical_ids
                USING in_recorder,previous_rows,proposed_rows,in_type_id,'logical:'||in_type_id;
            PERFORM a_tx_locks(logical_ids);
            PERFORM a_tx_mark(logical_ids);
        END IF;
        IF register_type.typ='md_accounting_register' THEN
            partition_id := a_accounting_lock_dimensions(in_type_id,touched_keys,in_params->'lock_for_update'='true');
        ELSE
            CALL a_lock_written_dimensions(in_type_id,touched_keys);
        END IF;
    END IF;

    IF register_type.typ = 'md_info_register'
       AND register_type.register_periodicity <> 'recorder_position'
       AND candidate_source IS NOT NULL
    THEN
        EXECUTE format('SELECT max(source."rn$")::text FROM %s %s HAVING count(*) > 1 ORDER BY min(source."rn$") LIMIT 1',
            candidate_source, CASE WHEN cardinality(logical_key_columns_sql) > 0
                THEN 'GROUP BY ' || array_to_string(logical_key_columns_sql, ', ') ELSE '' END)
            INTO conflicting_row_number USING in_recorder,previous_rows,proposed_rows;
        IF conflicting_row_number IS NOT NULL THEN
            RAISE EXCEPTION 'Record with these key fields exists: % (Information register; Line number: %)',
                register_type.type_name, conflicting_row_number;
        END IF;

        -- Loading still checks the candidate itself. A matching dimension
        -- key in a different recorder does not invalidate the replacement.
        IF in_load_mode IS NOT TRUE THEN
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
            EXECUTE statement INTO conflicting_row_number USING in_recorder,previous_rows,proposed_rows;
            IF conflicting_row_number IS NOT NULL THEN
                RAISE EXCEPTION 'Record with these key fields exists: % (Information register; Line number: %)',
                    register_type.type_name, conflicting_row_number;
            END IF;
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
            statement:=format('WITH written AS (%s RETURNING target.*)
                SELECT ARRAY(SELECT w::%s FROM written w ORDER BY w."rn$")',statement,main_rel);
            EXECUTE statement INTO persisted_rows USING in_recorder,previous_rows,proposed_rows;
        ELSE
            EXECUTE statement USING in_recorder,previous_rows,proposed_rows;
        END IF;
    END IF;

    IF with_events THEN
        CALL a_finish_register_set(ctx,result,in_type_id,in_mode,in_recorder,in_params,in_load_mode,
            previous_rows,persisted_rows,original_keys,touched_keys,memory_rows,partition_id,before_ctx.write_state);
        IF result.failed THEN
            write_refused := true;
            RAISE EXCEPTION USING ERRCODE = 'R1001', MESSAGE = 'Recorder register write refused';
        END IF;
        set_state:=before_ctx.write_state;
        IF guard_stack IS NOT NULL THEN
            PERFORM set_config('r1.recorder_register_write_stack', guard_stack, true);
        END IF;

        IF memory_rows IS NOT NULL AND memory_rows IS DISTINCT FROM persisted_rows AND in_mode='replace' THEN
            EXECUTE format('SELECT coalesce(jsonb_agg(%s ORDER BY r."rn$"), ''[]''::jsonb) FROM unnest($1) r',
                a_conf_full_json_expr(in_type_id,'r',false)) INTO local_rows USING memory_rows;
        END IF;
    ELSIF register_type.typ = 'md_accounting_register' THEN
        CALL a_accounting_apply_write(in_type_id,previous_rows,proposed_rows,partition_id);
    ELSE
        CALL a_call_rebuild_register_auxiliary(in_type_id, touched_keys);
    END IF;
    EXECUTE current_set_sql INTO out_data USING in_recorder;
    IF in_mode='replace' OR in_mode='append' AND (in_rows<>'[]' OR out_data<>'[]')
        OR in_mode='delete' AND old_snapshot<>'[]' THEN
        CALL a_exchange_changed(in_type_id,jsonb_build_object('-14',in_recorder),out_data='[]',old_snapshot);
    END IF;
    CALL a_exchange_end_scope(in_type_id);
    -- Registration and delete detection above always use the database image.
    IF in_mode='append' AND accounting_set THEN
        out_data := '[]';
    ELSIF local_rows IS NOT NULL THEN
        out_data := local_rows;
    END IF;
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
REVOKE ALL ON PROCEDURE a_typed_register_set(anyarray,a_ctx,a_result,text,text,uuid,jsonb,jsonb,jsonb,boolean,jsonb) FROM PUBLIC,r1_runtime;

-- Direct register writes and posting use the same typed array boundary.
CREATE OR REPLACE FUNCTION a_recorder_array_type(data anyarray) RETURNS text LANGUAGE plpgsql STABLE AS $array$
DECLARE register_id text;
BEGIN
    SELECT tm.id INTO register_id FROM pg_type a JOIN pg_type e ON e.oid=a.typelem
    JOIN a_type_map tm ON tm.class_oid=e.typrelid
    WHERE a.oid=pg_typeof(data)::oid AND tm.t_typ='t' AND tm.id ~ '^1[0-9a-f]{4}$'
      AND tm.typ IN ('md_info_register','md_accumulation_register','md_turnover_register','md_accounting_register');
    IF NOT FOUND THEN RAISE EXCEPTION 'Typed register-set write expects an array of a published recorder register composite'; END IF;
    IF data IS NULL OR coalesce(array_ndims(data),1)<>1 THEN
        RAISE EXCEPTION 'Register record set must be a one-dimensional non-null array';
    END IF;
    RETURN register_id;
END $array$;

CREATE OR REPLACE FUNCTION a_recorder_array_json(data anyarray, register_id text, in_mode text,
    in_load_mode boolean, posting_type text) RETURNS jsonb LANGUAGE plpgsql AS $encode$
DECLARE projection text; records jsonb; accounting boolean;
BEGIN
    SELECT typ='md_accounting_register' INTO STRICT accounting FROM a_type_map WHERE id=register_id;
    IF in_mode='delete' THEN
        SELECT 'jsonb_build_object(' || string_agg(format('%L, r.%I',field_id,field_name),', ' ORDER BY attnum) || ')'
        INTO projection FROM a_type_field_map WHERE owner_id=register_id AND field_name IN ('recorder$','rn$');
        IF projection IS NULL THEN RAISE EXCEPTION 'Typed register deletion requires recorder and row-number keys'; END IF;
    ELSE
        projection:=a_conf_full_json_expr(register_id,'r',false);
        IF accounting AND posting_type IS NOT NULL THEN
            -- New accounting rows prepared during Posting can omit the recorder and ordinal.
            projection:=projection || ' || jsonb_build_object(''-14'',coalesce(r."recorder$"::uuid,$2),''-12'',coalesce(r."rn$",0))';
        ELSIF (in_mode='replace' OR in_mode='append' AND accounting) AND in_load_mode IS NOT TRUE THEN
            projection:=projection || ' || jsonb_build_object(''-14'',r."recorder$")';
        END IF;
    END IF;
    EXECUTE format('SELECT coalesce(jsonb_agg(%s ORDER BY ordinality),''[]''::jsonb) FROM unnest($1) WITH ORDINALITY AS r',
        projection) INTO records USING data,CASE WHEN posting_type IS NOT NULL THEN a_accounting_empty_uuid(posting_type) END;
    RETURN records;
END $encode$;
REVOKE ALL ON FUNCTION a_recorder_array_type(anyarray),a_recorder_array_json(anyarray,text,text,boolean,text) FROM PUBLIC,r1_runtime;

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
    array_type_id text;
    input_json jsonb;
    output_json jsonb;
    field record;
    row_json jsonb;
    fields_sql text[];
    rows_sql text[] := '{}';
    sparse text[] := '{}';
    slot_kinds jsonb;
BEGIN
    IF result.failed THEN RETURN; END IF;
    IF in_mode <> 'read' THEN CALL a_exchange_barrier(); END IF;
    array_type_id:=a_recorder_array_type(data);
    SELECT * INTO STRICT register_type FROM a_type_map WHERE id=array_type_id;
    input_json:=a_recorder_array_json(data,register_type.id,in_mode,in_load_mode,NULL);
    CALL a_call_json_register_set(ctx, result, register_type.id, in_mode, in_recorder, input_json, output_json, in_params, in_load_mode);
    IF result.failed THEN RETURN; END IF;
    IF register_type.typ='md_accounting_register' THEN
        SELECT a_accounting_sparse_columns(to_jsonb(b)), (
            SELECT jsonb_object_agg(s->>'val_col',k.field_id)
              FROM jsonb_array_elements(b.ext_slots_dr||b.ext_slots_cr||b.ext_slots_single) s
              JOIN a_type_field_map k ON k.owner_id=b.type_id AND k.field_name=s->>'kind_col'
        ) INTO STRICT sparse,slot_kinds FROM a_accounting_register_binding b WHERE b.type_id=register_type.id;
    END IF;
    FOR row_json IN SELECT value FROM jsonb_array_elements(output_json) LOOP
        fields_sql := '{}';
        FOR field IN SELECT * FROM a_type_field_map WHERE owner_id = register_type.id ORDER BY attnum LOOP
            IF field.field_name=ANY(sparse) AND row_json->field.field_id='null'::jsonb THEN
                IF row_json->(slot_kinds->>field.field_name) IS DISTINCT FROM 'null'::jsonb AND slot_kinds ? field.field_name THEN
                    fields_sql := fields_sql || format('jsonb_populate_record(NULL::%I.%I,''{}'')',current_schema(),field.field_type_name);
                ELSE
                    fields_sql := fields_sql || format('NULL::%I.%I',current_schema(),field.field_type_name);
                END IF;
            ELSE
                fields_sql := fields_sql || a_conf_json_value_sql(
                    'field', field.field_type_id, field.field_typ, row_json -> field.field_id
                );
            END IF;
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

-- All writers and explicit data locks use the same typed keys and ordering.
DROP FUNCTION IF EXISTS a_data_lock_pairs(text,jsonb,text[],boolean,boolean,boolean,boolean);
DROP FUNCTION IF EXISTS a_data_lock_pairs(text,jsonb,text[],boolean,boolean,boolean,boolean,boolean);
CREATE OR REPLACE FUNCTION a_data_lock_pairs(in_type_id text, in_rows jsonb, selected text[],
    full_key boolean, wide boolean, exclusive_mode boolean, monthly boolean DEFAULT false,
    split_writer boolean DEFAULT false)
RETURNS TABLE(ns integer, k integer, ex boolean, partial_reader boolean, full_writer boolean) LANGUAGE plpgsql STABLE AS $pairs$
DECLARE
    t record;
    f record;
    other record;
    axis_ns integer;
    first_axis boolean;
    fields text[] := '{}';
    columns_sql text[] := '{}';
    month_fields text[] := '{}';
    prefix text := current_schema() || ':';
    pairs text[];
BEGIN
    SELECT * INTO STRICT t FROM a_type_map WHERE id=in_type_id AND t_typ='t';
    pairs := ARRAY[format('(%s,0,%L::boolean,false,false)',hashtext(prefix || 'space:' || in_type_id),wide AND exclusive_mode)];
    IF wide THEN
        RETURN QUERY SELECT hashtext(prefix || 'space:' || in_type_id),0,exclusive_mode,false,false;
        RETURN;
    END IF;
    FOR f IN SELECT m.owner_id, m.field_id,
            CASE WHEN m.field_name = 'account_dr$' AND t.typ = 'md_accounting_register' AND 'account$' = ANY(selected)
                THEN 'account$'::name ELSE m.field_name END AS field_name,
            m.attnum,
            format_type(a.atttypid,a.atttypmod) AS sql_type
        FROM a_type_field_map m JOIN pg_attribute a ON a.attrelid=t.class_oid AND a.attnum=m.attnum
        WHERE m.owner_id=in_type_id
          AND (m.field_name=ANY(selected)
               OR (t.typ='md_accounting_register' AND 'account$'=ANY(selected) AND m.field_name='account_dr$')
               OR (monthly AND m.field_id='-13'))
        ORDER BY m.attnum LOOP
        columns_sql := array_append(columns_sql,format('%I %s',f.field_name,f.sql_type));
        IF monthly AND f.field_id='-13' THEN month_fields := array_append(month_fields,format('date_trunc(''month'',r.%I)',f.field_name)); END IF;
        IF NOT f.field_name=ANY(selected) THEN CONTINUE; END IF;
        IF f.field_id='-1' THEN
            pairs := array_append(pairs,format('(%s,hashtext(r.%I::text),%L::boolean,false,false)',hashtext(prefix || 'object:' || in_type_id),f.field_name,exclusive_mode));
        ELSE
            fields := array_append(fields,format('r.%I',f.field_name));
            month_fields := array_append(month_fields,format('r.%I',f.field_name));
            pairs := array_append(pairs,format('(%s,pg_catalog.hash_record(ROW(r.%I)),%L::boolean,%L::boolean,%L::boolean)',
                hashtext(prefix || 'dimension:' || in_type_id || ':' || f.field_id),f.field_name,NOT full_key AND exclusive_mode,
                NOT full_key AND NOT exclusive_mode,full_key AND (exclusive_mode OR split_writer)));
            IF NOT full_key THEN
                -- Single predicates on different dimensions intersect for every value.
                -- Each direction distinguishes its own exclusive requests from all
                -- requests on the other axis; shared/shared stays compatible.
                FOR other IN SELECT field_id,attnum FROM a_type_field_map WHERE owner_id=in_type_id
                    AND (field_typ='d' OR (t.typ='md_accounting_register' AND field_name IN ('account$','account_dr$')))
                    AND field_id<>f.field_id LOOP
                    first_axis := f.attnum<other.attnum;
                    axis_ns := hashtext(prefix || 'partial:' || in_type_id || ':' ||
                        least(f.attnum,other.attnum) || ':' || greatest(f.attnum,other.attnum));
                    pairs := array_append(pairs,format('(%s,0,false,%L::boolean,%L::boolean)',
                        axis_ns,first_axis AND exclusive_mode,NOT first_axis));
                    pairs := array_append(pairs,format('(%s,1,false,%L::boolean,%L::boolean)',
                        axis_ns,first_axis,NOT first_axis AND exclusive_mode));
                END LOOP;
            END IF;
        END IF;
    END LOOP;
    IF full_key AND NOT 'ref$'=ANY(selected) THEN
        pairs := array_append(pairs,format('(%s,pg_catalog.hash_record(ROW(%s)),%L::boolean,%L::boolean,%L::boolean)',
            hashtext(prefix || 'dimensions:' || in_type_id),coalesce(nullif(array_to_string(fields,', '),''),'true'),
            exclusive_mode AND NOT split_writer,
            t.typ='md_accounting_register' AND NOT exclusive_mode AND NOT split_writer,
            split_writer));
        IF monthly THEN
            pairs := array_append(pairs,format('(%s,pg_catalog.hash_record(ROW(%s)),%L::boolean,false,false)',
                hashtext(prefix || 'dimensions:' || in_type_id),array_to_string(month_fields,', '),exclusive_mode));
        END IF;
    END IF;
    RETURN QUERY EXECUTE format('SELECT p.* FROM jsonb_to_recordset($1) AS r(%s)
        CROSS JOIN LATERAL (VALUES %s) AS p(ns,k,ex,partial_reader,full_writer)',
        coalesce(nullif(array_to_string(columns_sql,', '),''),'unused text'),array_to_string(pairs,', ')) USING in_rows;
END $pairs$;

-- Readers of a single dimension and writers of different full keys are each compatible
-- with their peers, but conflict across the two groups. Use transaction-scoped shared
-- markers for each group. The short session mutex only protects admission and is
-- released before waiting, including when a transaction revisits a key during posting.
CREATE OR REPLACE PROCEDURE a_take_data_lock_pair(ns integer,k integer,ex boolean,partial_reader boolean,full_writer boolean)
LANGUAGE plpgsql AS $intent$
DECLARE gate bigint; marker bigint; waiting bigint; held_marker bigint; held_gate bigint;
BEGIN
    PERFORM a_tx_lock_pair(ns,k,NOT ex);
    IF NOT partial_reader AND NOT full_writer THEN RETURN; END IF;
    gate := hashtextextended(ns::text || ':' || k::text,0) & (-4)::bigint;
    LOOP
        held_gate := gate;
        PERFORM pg_advisory_lock(gate);
        waiting := NULL;
        FOR marker IN SELECT gate+offset_ FROM (VALUES (1,full_writer),(2,partial_reader)) m(offset_,needed) WHERE needed LOOP
            held_marker := marker;
            IF NOT pg_try_advisory_lock(marker) THEN held_marker := NULL; waiting := marker; EXIT; END IF;
            PERFORM pg_advisory_unlock(marker);
            held_marker := NULL;
        END LOOP;
        IF waiting IS NULL THEN
            IF partial_reader THEN PERFORM pg_advisory_xact_lock_shared(gate+1); END IF;
            IF full_writer THEN PERFORM pg_advisory_xact_lock_shared(gate+2); END IF;
        END IF;
        PERFORM pg_advisory_unlock(gate);
        held_gate := NULL;
        IF waiting IS NULL THEN RETURN; END IF;
        -- A savepoint releases the transient waiter even if the caller is cancelled
        -- just after PostgreSQL grants the lock. The shared transaction markers persist.
        BEGIN
            PERFORM a_tx_lock(waiting);
            RAISE SQLSTATE 'ZDL01';
        EXCEPTION WHEN SQLSTATE 'ZDL01' THEN NULL;
        END;
    END LOOP;
EXCEPTION WHEN query_canceled OR OTHERS THEN
    IF held_marker IS NOT NULL THEN PERFORM pg_advisory_unlock(held_marker); END IF;
    IF held_gate IS NOT NULL THEN PERFORM pg_advisory_unlock(held_gate); END IF;
    RAISE;
END $intent$;
REVOKE ALL ON PROCEDURE a_take_data_lock_pair(integer,integer,boolean,boolean,boolean) FROM PUBLIC,r1_runtime;

-- A packet or cascade has a set of known writes, independent of wire or
-- traversal order. Use the same relation and (ns,k) order as a_call_data_lock.
-- A key with an empty array still denotes a relation to be written.
CREATE OR REPLACE PROCEDURE a_reserve_storage_writes(batch jsonb) LANGUAGE plpgsql AS $batch$
DECLARE target record; pair record; ids bigint[];
BEGIN
    IF batch IS NULL OR batch='{}' THEN RETURN; END IF;
    FOR target IN SELECT t.id,t.class_oid::regclass AS rel FROM a_type_map t
        WHERE batch ? t.id ORDER BY t.id LOOP
        EXECUTE format('LOCK TABLE %s IN ROW EXCLUSIVE MODE',target.rel);
    END LOOP;

    WITH groups_in AS MATERIALIZED (
        SELECT s.id,s.rows_in FROM jsonb_each(batch) s(id,rows_in) JOIN a_type_map t ON t.id=s.id
        WHERE t.typ='md_independent_info_register'
    ) SELECT array_agg(k) INTO ids FROM groups_in s
        CROSS JOIN LATERAL unnest(a_info_resources(s.id,NULL::uuid[],NULL::uuid[],s.rows_in)) k;
    IF ids IS NOT NULL THEN
        PERFORM a_tx_locks(ids);
        PERFORM a_tx_check(ids);
    END IF;

    FOR pair IN
        SELECT p.ns,p.k,bool_or(p.ex) AS exclusive_mode,bool_or(p.partial_reader) AS pr,bool_or(p.full_writer) AS fw
        FROM jsonb_each(batch) s(id,rows_in) JOIN a_type_map t ON t.id=s.id
        CROSS JOIN LATERAL a_data_lock_pairs(s.id,s.rows_in,CASE WHEN t.typ IN
            ('md_independent_info_register','md_info_register','md_accumulation_register','md_turnover_register')
            THEN ARRAY(SELECT f.field_name::text FROM a_type_field_map f
                WHERE f.owner_id=s.id AND f.field_typ='d' ORDER BY f.attnum) ELSE ARRAY['ref$'] END,
            true,false,true,t.typ='md_turnover_register') p
        GROUP BY p.ns,p.k ORDER BY p.ns,p.k LOOP
        CALL a_take_data_lock_pair(pair.ns,pair.k,pair.exclusive_mode,pair.pr,pair.fw);
    END LOOP;
END $batch$;
REVOKE ALL ON PROCEDURE a_reserve_storage_writes(jsonb) FROM PUBLIC,r1_runtime;

CREATE OR REPLACE PROCEDURE a_lock_written_dimensions(in_type_id text, in_keys jsonb)
LANGUAGE plpgsql AS $writer$
DECLARE
    dims text[];
    monthly boolean;
    reg_typ a_type_typ;
    pair record;
BEGIN
    IF in_keys IS NULL OR in_keys='[]'::jsonb THEN RETURN; END IF;
    SELECT typ INTO STRICT reg_typ FROM a_type_map WHERE id=in_type_id;
    IF reg_typ = 'md_accounting_register' THEN
        PERFORM a_accounting_lock_dimensions(in_type_id,in_keys,false);
        RETURN;
    END IF;
    SELECT coalesce(array_agg(field_name::text ORDER BY attnum),'{}') INTO dims
        FROM a_type_field_map WHERE owner_id=in_type_id AND field_typ='d';
    monthly := reg_typ = 'md_turnover_register';
    FOR pair IN SELECT ns,k,bool_or(ex) AS exclusive_mode,bool_or(partial_reader) AS pr,bool_or(full_writer) AS fw
        FROM a_data_lock_pairs(in_type_id,in_keys,dims,true,false,true,monthly)
        GROUP BY ns,k ORDER BY ns,k LOOP
        CALL a_take_data_lock_pair(pair.ns,pair.k,pair.exclusive_mode,pair.pr,pair.fw);
    END LOOP;
END $writer$;

CREATE OR REPLACE PROCEDURE a_call_data_lock(IN ctx a_ctx, INOUT result a_result, IN in_items jsonb,
    IN in_timeout_ms integer DEFAULT NULL)
LANGUAGE plpgsql AS $locks$
DECLARE
    item jsonb; row_value jsonb; entry record; f record; t record; lock_spec record; bound jsonb;
    expressions text[]; names text[]; typed_row jsonb; ranged boolean; is_object boolean;
    full_key boolean; wide boolean; exclusive_mode boolean; dim_count integer;
    table_requests jsonb := '[]'; key_requests jsonb := '[]'; keys jsonb;
    old_timeout text := current_setting('lock_timeout');
BEGIN
    IF result.failed THEN RETURN; END IF;
    CALL a_exchange_barrier();
    IF jsonb_typeof(in_items) IS DISTINCT FROM 'array' OR in_timeout_ms NOT BETWEEN 1 AND 600000 THEN
        RAISE EXCEPTION 'Invalid data lock items or timeout';
    END IF;
    FOR item IN SELECT value FROM jsonb_array_elements(in_items) LOOP
        IF jsonb_typeof(item) IS DISTINCT FROM 'object' OR item - ARRAY['type_id','mode','rows','values'] <> '{}'
            OR NOT item ?& ARRAY['type_id','mode'] OR item->>'type_id' !~ '^1[0-9a-f]{4}$'
            OR item->>'mode' NOT IN ('shared','exclusive') OR item->>'mode' IS NULL
            OR item ? 'rows' AND (item ? 'values' OR jsonb_typeof(item->'rows') IS DISTINCT FROM 'array') THEN
            RAISE EXCEPTION 'Invalid data lock specification';
        END IF;
        SELECT * INTO t FROM a_type_map WHERE id=item->>'type_id' AND t_typ='t' AND pg_object_kind='table'
            AND typ IN ('md_document','md_catalog','md_settings','md_characteristic_type_plan','md_chart_of_accounts','md_exchange_plan','md_independent_info_register',
                        'md_info_register','md_accumulation_register','md_turnover_register','md_accounting_register');
        IF NOT FOUND THEN RAISE EXCEPTION 'Unpublished data lock namespace'; END IF;
        exclusive_mode := item->>'mode'='exclusive';
        is_object := t.typ IN ('md_document','md_catalog','md_settings','md_characteristic_type_plan','md_chart_of_accounts','md_exchange_plan');
        IF t.typ = 'md_accounting_register' THEN
            EXECUTE 'SELECT 1 + coalesce(count(*), 0) FROM a_accounting_register_binding b CROSS JOIN LATERAL jsonb_array_elements(b.dimensions) d WHERE b.type_id = $1 AND (d->>''balance'')::boolean'
                INTO dim_count USING t.id;
        ELSE
            SELECT count(*) INTO dim_count FROM a_type_field_map WHERE owner_id=t.id AND field_typ='d';
        END IF;
        FOR row_value IN SELECT value FROM jsonb_array_elements(coalesce(item->'rows',jsonb_build_array(coalesce(item->'values','{}')))) LOOP
            IF jsonb_typeof(row_value) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'Lock row must be a field-id object'; END IF;
            names := '{}'; expressions := '{}'; ranged := false;
            FOR entry IN SELECT * FROM jsonb_each(row_value) LOOP
                SELECT * INTO f FROM a_type_field_map WHERE owner_id=t.id AND field_id=entry.key
                    AND CASE WHEN is_object THEN field_id='-1'
                             WHEN t.typ='md_accounting_register' THEN field_typ='d' OR field_id='-13' OR field_name IN ('account$','account_dr$','account_cr$')
                             ELSE field_typ='d' OR field_id='-13' END;
                IF NOT FOUND THEN RAISE EXCEPTION 'Field % is outside the lock namespace of %',entry.key,t.type_name; END IF;
                IF jsonb_typeof(entry.value)='object' AND entry.value ?| ARRAY['from','to'] THEN
                    IF NOT entry.value ?& ARRAY['from','to'] OR entry.value - ARRAY['from','to'] <> '{}' THEN RAISE EXCEPTION 'Invalid lock range'; END IF;
                    FOR bound IN SELECT value FROM jsonb_each(entry.value) LOOP
                        EXECUTE 'SELECT ' || a_conf_json_value_sql('field',f.field_type_id,f.field_typ,bound);
                    END LOOP;
                    ranged := true;
                ELSE
                    expressions := array_append(expressions,format('%L,to_jsonb(%s)',f.field_name,
                        a_conf_json_value_sql('field',f.field_type_id,f.field_typ,entry.value)));
                END IF;
                names := array_append(names,f.field_name::text);
            END LOOP;
            EXECUTE format('SELECT jsonb_build_object(%s)',array_to_string(expressions,',')) INTO typed_row;
            IF t.typ = 'md_accounting_register' AND (typed_row ? 'account_dr$' OR typed_row ? 'account_cr$') THEN
                DECLARE
                    side_rows jsonb := '[]'::jsonb;
                    norm_names text[];
                BEGIN
                    IF typed_row->>'account_dr$' IS NOT NULL AND (typed_row->>'account_dr$')::uuid > '00000000-0000-0000-0000-00000000ffff'::uuid THEN
                        side_rows := side_rows || jsonb_build_array((typed_row - ARRAY['account_dr$','account_cr$']) || jsonb_build_object('account$', typed_row->'account_dr$'));
                    END IF;
                    IF typed_row->>'account_cr$' IS NOT NULL AND (typed_row->>'account_cr$')::uuid > '00000000-0000-0000-0000-00000000ffff'::uuid THEN
                        side_rows := side_rows || jsonb_build_array((typed_row - ARRAY['account_dr$','account_cr$']) || jsonb_build_object('account$', typed_row->'account_cr$'));
                    END IF;
                    SELECT array_agg(DISTINCT CASE WHEN n IN ('account_dr$','account_cr$') THEN 'account$' ELSE n END)
                      INTO norm_names FROM unnest(names) n;
                    names := coalesce(norm_names, '{}');
                    full_key := NOT ranged AND dim_count>0 AND cardinality(array_remove(names,'period$'))=dim_count;
                    wide := ranged OR names='{}' OR 'period$'=ANY(names) AND NOT full_key OR NOT full_key AND cardinality(names)>1;
                    names := array_remove(names,'period$');
                    table_requests := table_requests || jsonb_build_object('id',t.id,'rel',t.type_name,'writes',exclusive_mode,'broad',wide);
                    IF jsonb_array_length(side_rows) > 0 THEN
                        SELECT coalesce(jsonb_agg(to_jsonb(p)), '[]') INTO keys FROM a_data_lock_pairs(t.id,side_rows,names,full_key,wide,exclusive_mode) p;
                        key_requests := key_requests || keys;
                    END IF;
                END;
            ELSE
                full_key := NOT ranged AND CASE WHEN is_object THEN names=ARRAY['ref$'] ELSE
                    dim_count>0 AND cardinality(array_remove(names,'period$'))=dim_count END;
                wide := ranged OR names='{}' OR 'period$'=ANY(names) AND (NOT full_key OR t.typ='md_turnover_register')
                        OR NOT full_key AND cardinality(names)>1;
                names := array_remove(names,'period$');
                table_requests := table_requests || jsonb_build_object('id',t.id,'rel',t.type_name,'writes',exclusive_mode,'broad',wide);
                SELECT coalesce(jsonb_agg(to_jsonb(p)), '[]') INTO keys FROM a_data_lock_pairs(t.id,jsonb_build_array(typed_row),
                    names,full_key,wide,exclusive_mode) p;
                key_requests := key_requests || keys;
            END IF;
        END LOOP;
    END LOOP;
    IF in_timeout_ms IS NOT NULL THEN PERFORM set_config('lock_timeout',in_timeout_ms::text,true); END IF;
    FOR lock_spec IN SELECT id,rel,bool_or(writes) AS writes,bool_or(broad) AS broad
        FROM jsonb_to_recordset(table_requests) r(id text,rel text,writes boolean,broad boolean)
        GROUP BY id,rel ORDER BY id LOOP
        EXECUTE format('LOCK TABLE %I.%I IN %s MODE',current_schema(),lock_spec.rel,
            CASE WHEN lock_spec.broad AND lock_spec.writes THEN 'SHARE ROW EXCLUSIVE' WHEN lock_spec.broad THEN 'SHARE'
                WHEN lock_spec.writes THEN 'ROW EXCLUSIVE' ELSE 'ACCESS SHARE' END);
    END LOOP;
    FOR lock_spec IN SELECT ns,k,bool_or(ex) AS exclusive_mode,bool_or(partial_reader) AS pr,bool_or(full_writer) AS fw
        FROM jsonb_to_recordset(key_requests) p(ns integer,k integer,ex boolean,partial_reader boolean,full_writer boolean)
        GROUP BY ns,k ORDER BY ns,k LOOP
        CALL a_take_data_lock_pair(lock_spec.ns,lock_spec.k,lock_spec.exclusive_mode,lock_spec.pr,lock_spec.fw);
    END LOOP;
    IF in_timeout_ms IS NOT NULL THEN PERFORM set_config('lock_timeout',old_timeout,true); END IF;
EXCEPTION WHEN deadlock_detected OR serialization_failure THEN RAISE;
WHEN lock_not_available THEN CALL a_log_error(result.msg,result.failed,'Data lock timed out (55P03)');
WHEN OTHERS THEN CALL a_log_error(result.msg,result.failed,SQLERRM);
END $locks$;

CREATE OR REPLACE PROCEDURE a_call_lock_register_dimensions(IN ctx a_ctx, INOUT result a_result, IN in_mode text,
    IN in_rows anyarray, IN in_timeout_ms integer DEFAULT NULL)
LANGUAGE plpgsql AS $typed$
DECLARE t record; pairs text; rows jsonb;
BEGIN
    IF result.failed THEN RETURN; END IF;
    CALL a_exchange_barrier();
    SELECT tm.* INTO STRICT t FROM a_type_map tm JOIN pg_class c ON c.oid=tm.class_oid
        JOIN pg_type a ON a.typelem=c.reltype WHERE a.oid=pg_typeof(in_rows) AND tm.id ~ '^1[0-9a-f]{4}$'
        AND tm.typ IN ('md_info_register','md_independent_info_register','md_turnover_register','md_accumulation_register','md_accounting_register');
    SELECT string_agg(format('%L,(%s)->%L',f.field_id,a_conf_full_json_expr(t.id,'r',false),f.field_id),', ' ORDER BY f.attnum)
        INTO pairs FROM a_type_field_map f
       WHERE owner_id=t.id AND (field_typ='d' OR t.typ='md_accounting_register' AND f.field_name IN ('account$','account_dr$','account_cr$'));
    IF pairs IS NULL THEN
        rows := '[]'::jsonb;
    ELSE
        EXECUTE format('SELECT coalesce(jsonb_agg(jsonb_build_object(%s)),''[]'') FROM unnest($1) r',pairs) INTO rows USING in_rows;
    END IF;
    CALL a_call_data_lock(ctx,result,jsonb_build_array(jsonb_build_object('type_id',t.id,'mode',in_mode,'rows',rows)),in_timeout_ms);
EXCEPTION WHEN deadlock_detected OR serialization_failure THEN RAISE;
WHEN OTHERS THEN CALL a_log_error(result.msg,result.failed,SQLERRM);
END $typed$;
REVOKE ALL ON FUNCTION a_data_lock_pairs(text,jsonb,text[],boolean,boolean,boolean,boolean,boolean) FROM PUBLIC,r1_runtime;
REVOKE ALL ON PROCEDURE a_lock_written_dimensions(text,jsonb), a_call_data_lock(a_ctx,a_result,jsonb,integer),
    a_call_lock_register_dimensions(a_ctx,a_result,text,anyarray,integer) FROM PUBLIC,r1_runtime;

CREATE OR REPLACE PROCEDURE a_lock_written_object(in_type_id text,in_ref uuid)
LANGUAGE plpgsql AS $object$
DECLARE rel name; pair record;
BEGIN
    SELECT type_name INTO STRICT rel FROM a_type_map WHERE id=in_type_id;
    EXECUTE format('LOCK TABLE %I.%I IN ROW EXCLUSIVE MODE',current_schema(),rel);
    FOR pair IN SELECT ns,k,ex FROM (VALUES
        (hashtext(current_schema() || ':space:' || in_type_id),0,false),
        (hashtext(current_schema() || ':object:' || in_type_id),hashtext(in_ref::text),true)) p(ns,k,ex) ORDER BY ns,k LOOP
        PERFORM a_tx_lock_pair(pair.ns,pair.k,NOT pair.ex);
    END LOOP;
END $object$;
REVOKE ALL ON PROCEDURE a_lock_written_object(text,uuid) FROM PUBLIC,r1_runtime;

CREATE TABLE IF NOT EXISTS a_edit_lock (
    type_id text NOT NULL,
    target_key text NOT NULL,
    session_id a_session_uuid NOT NULL REFERENCES a_auth_session(id) ON DELETE CASCADE,
    form_id uuid NOT NULL,
    owner_user_ref a_auth_user_uuid NOT NULL,
    locked_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    expires_at timestamptz NOT NULL,
    PRIMARY KEY (type_id,target_key)
);
CREATE INDEX IF NOT EXISTS a_edit_lock_session_form_idx ON a_edit_lock(session_id,form_id);
CREATE INDEX IF NOT EXISTS a_edit_lock_expires_idx ON a_edit_lock(expires_at);
REVOKE ALL ON a_edit_lock FROM PUBLIC,r1_runtime;

CREATE OR REPLACE FUNCTION a_require_edit_session(ctx a_ctx) RETURNS void LANGUAGE plpgsql STABLE AS $session$
BEGIN
    IF ctx.current_user_ref IS NULL OR NOT EXISTS (SELECT FROM a_auth_session s WHERE s.id=ctx.session_id
        AND s.owner=ctx.real_user_ref AND s.expire>clock_timestamp() AND a_runtime_site_ref(s.site_id)=ctx.site) THEN
        RAISE EXCEPTION 'Active application session required for editing';
    END IF;
END $session$;

-- Object capabilities restrict visible objects. Register editors also check the
-- native UPDATE policy on the stored row selected by the canonical dimension key.
CREATE OR REPLACE PROCEDURE a_require_edit_target(IN ctx a_ctx, INOUT result a_result, IN in_types jsonb,
    IN in_type_id text, IN in_target_key jsonb, IN in_expected_version bigint, OUT target text)
LANGUAGE plpgsql AS $target$
DECLARE t record; visible record; reply jsonb; statement text;
BEGIN
    SELECT * INTO t FROM a_type_map WHERE id=in_type_id AND id ~ '^1[0-9a-f]{4}$' AND t_typ='t'
        AND ctx.site=ANY(sites) AND pg_object_kind='table' AND typ IN ('md_document','md_catalog','md_settings','md_characteristic_type_plan','md_chart_of_accounts','md_exchange_plan','md_independent_info_register');
    IF NOT FOUND THEN RAISE EXCEPTION 'Edit lock type unavailable for this site'; END IF;
    IF (coalesce((in_types->>(('x'||right(t.id,4))::bit(16)::int)::text)::int,0) & 4) = 0 THEN
        RAISE EXCEPTION 'Editing this record is not permitted';
    END IF;
    IF t.typ='md_independent_info_register' THEN
        IF in_expected_version IS NOT NULL THEN RAISE EXCEPTION 'Independent register rows have no object version'; END IF;
        CALL a_call_json_info_register_editor(ctx,result,in_type_id,'load_for_edit',in_target_key,NULL,NULL,reply);
        IF result.failed THEN RETURN; END IF;
        target := (reply->'key')::text;
    ELSE
        IF jsonb_typeof(in_target_key) IS DISTINCT FROM 'string' THEN RAISE EXCEPTION 'Object reference required'; END IF;
        target := ((in_target_key #>> '{}')::uuid)::text;
        statement := format('SELECT count(*)::integer,jsonb_agg("version$") FROM %I.%I WHERE "ref$"=%L::uuid',current_schema(),t.type_name,target);
        SELECT * INTO visible FROM a_execute_rls_info_register_statement(statement,current_schema());
        IF visible.row_count <> 1 OR in_expected_version IS NOT NULL AND (visible.rows->>0)::bigint IS DISTINCT FROM in_expected_version THEN
            RAISE EXCEPTION 'Object was modified or deleted; reload before editing';
        END IF;
        IF (coalesce((a_object_capabilities(ctx,t.id,target::uuid)->>'mask')::int,127) & 4) = 0 THEN
            RAISE EXCEPTION 'Editing this record is not permitted';
        END IF;
    END IF;
END $target$;
REVOKE ALL ON PROCEDURE a_require_edit_target(a_ctx,a_result,jsonb,text,jsonb,bigint) FROM PUBLIC,r1_runtime;

CREATE OR REPLACE PROCEDURE a_call_lock_data_for_edit(IN ctx a_ctx, INOUT result a_result, IN in_type_id text,
    IN in_target_key jsonb, IN in_expected_version bigint, IN in_form_id uuid, IN in_ttl_seconds integer DEFAULT 900,
    INOUT out_info jsonb DEFAULT NULL)
LANGUAGE plpgsql AS $edit$
DECLARE target text; held a_edit_lock%ROWTYPE;
    form uuid := coalesce(in_form_id,'00000000-0000-0000-0000-000000000000'); owner_name text; owner_email text;
BEGIN
    out_info := NULL;
    IF result.failed THEN RETURN; END IF;
    PERFORM a_require_edit_session(ctx);
    IF in_ttl_seconds IS NULL OR in_ttl_seconds NOT BETWEEN 60 AND 3600 THEN RAISE EXCEPTION 'Edit lock TTL must be 60..3600 seconds'; END IF;
    CALL a_require_edit_target(ctx,result,a_capabilities(ctx)->'types',in_type_id,in_target_key,in_expected_version,target);
    IF result.failed THEN RETURN; END IF;
    IF NOT pg_try_advisory_xact_lock(hashtext(current_schema() || ':edit:' || in_type_id),hashtext(target)) THEN
        RAISE EXCEPTION 'Another transaction is acquiring this edit lock';
    END IF;
    INSERT INTO a_edit_lock AS l(type_id,target_key,session_id,form_id,owner_user_ref,expires_at)
        VALUES(in_type_id,target,ctx.session_id,form,ctx.current_user_ref,clock_timestamp()+make_interval(secs=>in_ttl_seconds))
        ON CONFLICT(type_id,target_key) DO UPDATE SET session_id=excluded.session_id,form_id=excluded.form_id,
            owner_user_ref=excluded.owner_user_ref,expires_at=excluded.expires_at,
            locked_at=CASE WHEN l.session_id=excluded.session_id AND l.form_id=excluded.form_id AND l.expires_at>clock_timestamp()
                           THEN l.locked_at ELSE excluded.locked_at END
        WHERE l.session_id=excluded.session_id AND l.form_id=excluded.form_id OR l.expires_at<=clock_timestamp()
           OR NOT EXISTS(SELECT FROM a_auth_session s WHERE s.id=l.session_id AND s.expire>clock_timestamp())
        RETURNING * INTO held;
    IF FOUND THEN
        out_info := jsonb_build_object('locked',true,'locked_at',held.locked_at,'expires_at',held.expires_at);
    ELSE
        SELECT * INTO STRICT held FROM a_edit_lock WHERE type_id=in_type_id AND target_key=target;
        SELECT name_from_vendor,email INTO owner_name,owner_email FROM a_auth_user WHERE id=held.owner_user_ref;
        out_info := jsonb_build_object('locked',false,'owner_user_ref',held.owner_user_ref,'owner_name',owner_name,'owner_email',owner_email,
            'locked_at',held.locked_at,'expires_at',held.expires_at,'same_session',held.session_id=ctx.session_id);
        CALL a_log_error(result.msg,result.failed,format('Object is locked for editing by %s since %s',owner_name,held.locked_at));
    END IF;
EXCEPTION WHEN serialization_failure OR deadlock_detected THEN RAISE;
WHEN OTHERS THEN CALL a_log_error(result.msg,result.failed,SQLERRM);
END $edit$;

CREATE OR REPLACE PROCEDURE a_call_unlock_data_for_edit(IN ctx a_ctx,INOUT result a_result,IN in_type_id text DEFAULT NULL,
    IN in_target_key jsonb DEFAULT NULL,IN in_form_id uuid DEFAULT NULL) LANGUAGE plpgsql AS $unlock$
DECLARE target text; t record;
BEGIN
    IF result.failed THEN RETURN; END IF;
    PERFORM a_require_edit_session(ctx);
    IF in_type_id IS NOT NULL THEN
        SELECT * INTO STRICT t FROM a_type_map WHERE id=in_type_id AND ctx.site=ANY(sites);
        IF in_target_key IS NOT NULL THEN
            target := CASE WHEN t.typ='md_independent_info_register' THEN
                a_info_register_editor_key(t.id,a_info_register_period_row(in_target_key,t.register_periodicity))::text
                ELSE ((in_target_key #>> '{}')::uuid)::text END;
        END IF;
    ELSIF in_target_key IS NOT NULL THEN RAISE EXCEPTION 'Target key requires a type'; END IF;
    DELETE FROM a_edit_lock WHERE session_id=ctx.session_id AND form_id=coalesce(in_form_id,'00000000-0000-0000-0000-000000000000')
        AND (in_type_id IS NULL OR type_id=in_type_id) AND (target IS NULL OR target_key=target);
EXCEPTION WHEN serialization_failure OR deadlock_detected THEN RAISE;
WHEN OTHERS THEN CALL a_log_error(result.msg,result.failed,SQLERRM);
END $unlock$;

CREATE OR REPLACE PROCEDURE a_call_renew_edit_locks(IN ctx a_ctx,INOUT result a_result,IN in_form_id uuid,IN in_ttl_seconds integer DEFAULT 900)
LANGUAGE plpgsql AS $renew$
DECLARE held record; types jsonb; target text;
BEGIN
    IF result.failed THEN RETURN; END IF;
    PERFORM a_require_edit_session(ctx);
    IF in_ttl_seconds IS NULL OR in_ttl_seconds NOT BETWEEN 60 AND 3600 THEN RAISE EXCEPTION 'Edit lock TTL must be 60..3600 seconds'; END IF;
    types := a_capabilities(ctx)->'types';
    FOR held IN SELECT l.type_id,l.target_key,t.typ FROM a_edit_lock l JOIN a_type_map t ON t.id=l.type_id
        WHERE l.session_id=ctx.session_id AND l.form_id=coalesce(in_form_id,'00000000-0000-0000-0000-000000000000')
          AND l.expires_at>clock_timestamp() ORDER BY l.type_id,l.target_key LOOP
        CALL a_require_edit_target(ctx,result,types,held.type_id,CASE WHEN held.typ='md_independent_info_register'
            THEN held.target_key::jsonb ELSE to_jsonb(held.target_key) END,NULL,target);
        IF result.failed THEN RETURN; END IF;
    END LOOP;
    UPDATE a_edit_lock SET expires_at=clock_timestamp()+make_interval(secs=>in_ttl_seconds)
        WHERE session_id=ctx.session_id AND form_id=coalesce(in_form_id,'00000000-0000-0000-0000-000000000000') AND expires_at>clock_timestamp();
    IF NOT FOUND THEN RAISE EXCEPTION 'Edit lock expired; acquire it again'; END IF;
EXCEPTION WHEN serialization_failure OR deadlock_detected THEN RAISE;
WHEN OTHERS THEN CALL a_log_error(result.msg,result.failed,SQLERRM);
END $renew$;
REVOKE ALL ON FUNCTION a_require_edit_session(a_ctx) FROM PUBLIC,r1_runtime;
REVOKE ALL ON PROCEDURE a_call_lock_data_for_edit(a_ctx,a_result,text,jsonb,bigint,uuid,integer,jsonb),
    a_call_unlock_data_for_edit(a_ctx,a_result,text,jsonb,uuid),a_call_renew_edit_locks(a_ctx,a_result,uuid,integer) FROM PUBLIC,r1_runtime;
