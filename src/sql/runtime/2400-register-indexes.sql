-- Managed access paths for recorder-owned register tables.
-- Identity remains the primary key (recorder$, rn$); these indexes serve
-- analytical-key validation, slices, intervals, balances, and turnovers.
DROP PROCEDURE IF EXISTS a_call_conf_publish_register_indexes CASCADE;
CREATE PROCEDURE a_call_conf_publish_register_indexes(INOUT io_messages text[]) AS
$$
DECLARE
    owner record;
    dimensions text[];
    specs jsonb[] := '{}';
    spec jsonb;
    expected_names text[] := '{}';
    index_name text;
    create_sql text;
    index_oid oid;
    existing record;
    marker jsonb;
BEGIN
    -- Leave resources out of indexes and reserve heap space for HOT updates.
    FOR owner IN
        SELECT t.type_name FROM a_type_map t JOIN pg_class c ON c.oid = t.class_oid
        WHERE t.t_typ = 't' AND t.typ = 'md_accumulation_register' AND t.id ~ '^5[0-9a-f]{4}$'
          AND NOT coalesce(c.reloptions, '{}'::text[]) @> ARRAY['fillfactor=75',
            'autovacuum_vacuum_scale_factor=0.02', 'autovacuum_vacuum_threshold=500', 'autovacuum_analyze_scale_factor=0.02']
        ORDER BY t.id
    LOOP
        EXECUTE format('ALTER TABLE %I.%I SET (fillfactor=75, autovacuum_vacuum_scale_factor=0.02, '
            'autovacuum_vacuum_threshold=500, autovacuum_analyze_scale_factor=0.02)', current_schema(), owner.type_name);
    END LOOP;

    FOR owner IN
        SELECT *
        FROM a_type_map
        WHERE t_typ = 't'
          AND id ~ '^1[0-9a-f]{4}$'
          AND (typ IN ('md_info_register', 'md_accumulation_register', 'md_turnover_register', 'md_accounting_register')
               OR typ = 'md_independent_info_register' AND register_periodicity IS NOT NULL)
        ORDER BY id
    LOOP
        IF owner.typ = 'md_accounting_register' THEN
            DECLARE
                b record;
                has_padj boolean := false;
                key_tail text;
            BEGIN
                SELECT * INTO b FROM a_accounting_register_binding WHERE type_id = owner.id;
                IF FOUND THEN
                    has_padj := b.period_adjustment_length > 0;
                    key_tail := CASE WHEN has_padj
                        THEN '"period$", "period_adjustment$", "recorder$", "rn$"'
                        ELSE '"period$", "recorder$", "rn$"' END;
                    specs := specs || jsonb_build_object(
                        'name', format('ri_%s_period_rec', right(owner.id, 4)),
                        'table', owner.type_name,
                        'keys', key_tail,
                        'unique', true
                    );
                    IF b.correspondence THEN
                        specs := specs || jsonb_build_object(
                            'name', format('ri_%s_acc_dr', right(owner.id, 4)),
                            'table', owner.type_name,
                            'keys', '"account_dr$", ' || key_tail,
                            'unique', true
                        );
                        specs := specs || jsonb_build_object(
                            'name', format('ri_%s_acc_cr', right(owner.id, 4)),
                            'table', owner.type_name,
                            'keys', '"account_cr$", ' || key_tail,
                            'unique', true
                        );
                    ELSE
                        specs := specs || jsonb_build_object(
                            'name', format('ri_%s_acc', right(owner.id, 4)),
                            'table', owner.type_name,
                            'keys', '"account$", ' || key_tail,
                            'unique', true
                        );
                    END IF;
                ELSE
                    specs := specs || jsonb_build_object(
                        'name', format('ri_%s_period_rec', right(owner.id, 4)),
                        'table', owner.type_name,
                        'keys', '"period$", "recorder$", "rn$"',
                        'unique', true
                    );
                END IF;
            END;
            CONTINUE;
        END IF;
        SELECT coalesce(array_agg(format('%I', field_name) ORDER BY attnum), '{}')
        INTO dimensions
        FROM a_type_field_map
        WHERE owner_id = owner.id
          AND field_typ = 'd';

        IF owner.typ = 'md_info_register' AND owner.register_periodicity = 'nonperiodic' THEN
            IF cardinality(dimensions) > 0 THEN
                specs := specs || jsonb_build_object(
                    'name', format('ri_%s_key', right(owner.id, 4)),
                    'table', owner.type_name,
                    'keys', array_to_string(dimensions, ', '),
                    'unique', false
                );
            END IF;
        ELSIF owner.typ = 'md_independent_info_register' THEN
            IF cardinality(dimensions) > 0 THEN
                specs := specs || jsonb_build_object('name', format('ri_%s_key_period', right(owner.id, 4)),
                    'table', owner.type_name, 'keys', array_to_string(dimensions || ARRAY['"period$"'], ', '), 'unique', false);
            END IF;
        ELSIF owner.typ = 'md_info_register'
              AND owner.register_periodicity IN ('second', 'day', 'month', 'quarter', 'year')
        THEN
            specs := specs || jsonb_build_object(
                'name', format('ri_%s_period_key', right(owner.id, 4)),
                'table', owner.type_name,
                'keys', array_to_string(ARRAY[format('%I', 'period$')] || dimensions || ARRAY[format('%I', 'active$')], ', '),
                'unique', false
            );
            specs := specs || jsonb_build_object(
                'name', format('ri_%s_key_period', right(owner.id, 4)),
                'table', owner.type_name,
                'keys', array_to_string(dimensions || ARRAY[format('%I', 'period$'), format('%I', 'active$')], ', '),
                'unique', false
            );
        ELSIF owner.typ = 'md_info_register' AND owner.register_periodicity = 'recorder_position' THEN
            specs := specs || jsonb_build_object(
                'name', format('ri_%s_period_rec', right(owner.id, 4)),
                'table', owner.type_name,
                'keys', array_to_string(ARRAY[format('%I', 'period$'), format('%I', 'recorder$'), format('%I', 'rn$')], ', '),
                'unique', true
            );
            specs := specs || jsonb_build_object(
                'name', format('ri_%s_key_position', right(owner.id, 4)),
                'table', owner.type_name,
                'keys', array_to_string(dimensions || ARRAY[
                    format('%I', 'period$'), format('%I', 'recorder$'), format('%I', 'rn$'), format('%I', 'active$')
                ], ', '),
                'unique', true
            );
        ELSE
            specs := specs || jsonb_build_object(
                'name', format('ri_%s_period_rec', right(owner.id, 4)),
                'table', owner.type_name,
                'keys', array_to_string(ARRAY[format('%I', 'period$'), format('%I', 'recorder$'), format('%I', 'rn$')], ', '),
                'unique', true
            );
            IF cardinality(dimensions) > 0 THEN
                specs := specs || jsonb_build_object(
                    'name', format('ri_%s_key_period', right(owner.id, 4)),
                    'table', owner.type_name,
                    'keys', array_to_string(dimensions || ARRAY[
                        format('%I', 'period$'), format('%I', 'recorder$'), format('%I', 'rn$')
                    ], ', '),
                    'unique', true
                );
            END IF;
        END IF;
    END LOOP;

    -- Each materialized slice contains one winner per set of dimensions, including the singleton case.
    FOR owner IN SELECT id,type_name FROM a_type_map WHERE t_typ='t' AND id ~ '^[34][0-9a-f]{4}$'
        AND typ IN ('md_info_register','md_independent_info_register') ORDER BY id LOOP
        SELECT array_agg(format('%I',field_name) ORDER BY attnum) INTO dimensions
        FROM a_type_field_map WHERE owner_id=owner.id AND field_typ='d';
        specs := specs || jsonb_build_object('name','ri_'||owner.id||'_winner','table',owner.type_name,
            'keys',coalesce(array_to_string(dimensions, ', '),'(true)'),'unique',true,
            'nulls_not_distinct',EXISTS (SELECT FROM a_type_field_map
                WHERE owner_id=owner.id AND field_typ='d' AND field_type_t_typ IN ('u','s')
                  AND owner_typ='md_info_register'));
    END LOOP;
    FOREACH spec IN ARRAY specs LOOP
        index_name := spec ->> 'name';
        expected_names := array_append(expected_names, index_name);
        create_sql := format(
            'CREATE %sINDEX %I ON %I.%I (%s)%s',
            CASE WHEN (spec ->> 'unique')::boolean THEN 'UNIQUE ' ELSE '' END,
            index_name, current_schema(), spec ->> 'table', spec ->> 'keys',
            CASE WHEN (spec ->> 'nulls_not_distinct')::boolean THEN ' NULLS NOT DISTINCT' ELSE '' END
        );
        index_oid := to_regclass(format('%I.%I', current_schema(), index_name));
        IF index_oid IS NOT NULL THEN
            SELECT c.relkind, obj_description(c.oid, 'pg_class') AS comment
            INTO existing
            FROM pg_class c
            WHERE c.oid = index_oid;
            IF existing.relkind <> 'i'
               OR NOT coalesce(starts_with(existing.comment, 'r1:register-index:'), false)
            THEN
                RAISE EXCEPTION 'Register index name is occupied by an unmanaged object: %', index_name;
            END IF;
            marker := substring(existing.comment FROM length('r1:register-index:') + 1)::jsonb;
            IF marker ->> 'request' = create_sql
               AND marker ->> 'definition' = pg_get_indexdef(index_oid)
            THEN
                CONTINUE;
            END IF;
            EXECUTE format('DROP INDEX %I.%I', current_schema(), index_name);
        END IF;

        BEGIN
            EXECUTE create_sql;
        EXCEPTION WHEN unique_violation THEN
            -- An older deployment could retain two winners per key at repeatable read.
            -- Only the derived slice is rebuilt. A conflict on any other index remains an error.
            IF index_name !~ '^ri_[34][0-9a-f]{4}_winner$' THEN RAISE; END IF;
            CALL a_call_rebuild_register_auxiliary('1'||substring(index_name FROM 5 FOR 4),NULL);
            EXECUTE create_sql;
        END;
        index_oid := to_regclass(format('%I.%I', current_schema(), index_name));
        EXECUTE format(
            'COMMENT ON INDEX %I.%I IS %L',
            current_schema(), index_name,
            'r1:register-index:' || jsonb_build_object(
                'request', create_sql,
                'definition', pg_get_indexdef(index_oid)
            )::text
        );
        CALL a_log_debug(io_messages, true, 'Created register index ' || index_name);
    END LOOP;

    FOR existing IN
        SELECT c.relname
        FROM pg_class c
        JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = current_schema()
          AND c.relkind = 'i'
          AND starts_with(obj_description(c.oid, 'pg_class'), 'r1:register-index:')
          AND NOT c.relname = ANY(expected_names)
    LOOP
        EXECUTE format('DROP INDEX %I.%I', current_schema(), existing.relname);
    END LOOP;
END;
$$ LANGUAGE plpgsql;
