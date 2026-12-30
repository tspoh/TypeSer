-- Register dimension checks are applied to typed rows after BeforeWrite.
-- Build one expression per declared dimension, never look up metadata per row.
CREATE OR REPLACE FUNCTION a_register_dimension_filled(
    kind a_type_typ, type_id text, value_expr text
) RETURNS text LANGUAGE plpgsql STABLE AS $filled$
DECLARE
    members text;
BEGIN
    CASE kind
        WHEN 'md_boolean' THEN RETURN format('%s IS NOT NULL',value_expr);
        WHEN 'md_number' THEN RETURN format('%s <> 0',value_expr);
        WHEN 'md_temporal' THEN RETURN format('%s::timestamp <> timestamp ''0001-01-01''',value_expr);
        WHEN 'md_string' THEN
            IF EXISTS (SELECT FROM a_type_map t WHERE t.id=type_id AND t.type_name='sys_uuid') THEN
                RETURN format('%s::uuid <> ''00000000-0000-0000-0000-000000000000''::uuid',value_expr);
            END IF;
            RETURN format('%s::text ~ ''[^[:space:]]''',value_expr);
        WHEN 'md_scalar_ref_union' THEN
            SELECT string_agg(CASE WHEN f.field_id='r' THEN
                        format('NOT a_accounting_is_empty_ref((%s).%I::uuid)',value_expr,f.field_name)
                    ELSE a_register_dimension_filled(f.field_type_typ,f.field_type_id,
                        format('(%s).%I',value_expr,f.field_name)) END, ' OR ' ORDER BY f.attnum)
                INTO members FROM a_type_field_map f WHERE f.owner_id=type_id;
            IF members IS NULL THEN RAISE EXCEPTION 'Unknown register dimension union %',type_id; END IF;
            RETURN '('||members||')';
        ELSE RETURN format('NOT a_accounting_is_empty_ref(%s::uuid)',value_expr);
    END CASE;
END $filled$;
REVOKE ALL ON FUNCTION a_register_dimension_filled(a_type_typ,text,text) FROM PUBLIC,r1_runtime;

CREATE OR REPLACE FUNCTION a_register_dimension_clause(
    kind a_type_typ, type_id text, col text
) RETURNS text LANGUAGE sql STABLE AS $clause$
    SELECT format(' WHEN (%s) IS NOT TRUE THEN %L',
        a_register_dimension_filled(kind,type_id,format('source.%I',col)),col)
$clause$;
REVOKE ALL ON FUNCTION a_register_dimension_clause(a_type_typ,text,text) FROM PUBLIC,r1_runtime;

-- The stored identity is the calendar period (when present), followed by dimensions.
-- Normalize before the temporal domain cast: date-only fields also accept an intraday input.
CREATE OR REPLACE FUNCTION a_info_register_period_row(in_row jsonb, in_periodicity text)
RETURNS jsonb AS $$
DECLARE
    normalized timestamp;
BEGIN
    IF in_periodicity IS NULL THEN RETURN in_row; END IF;
    IF jsonb_typeof(in_row -> '-13') IS DISTINCT FROM 'string' THEN
        RAISE EXCEPTION 'Register period is required' USING ERRCODE = '23502';
    END IF;
    normalized := date_trunc(in_periodicity, (in_row ->> '-13')::timestamp);
    RETURN jsonb_set(in_row, '{-13}', to_jsonb(to_char(normalized, 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')));
END;
$$ LANGUAGE plpgsql IMMUTABLE;

-- Materialize the keys from typed rows: hash_record treats equal numeric values with
-- different scales identically. Acquire locks in actual lock-ID order before rebuilding.
CREATE OR REPLACE FUNCTION a_lock_independent_slice_keys(in_type_id text, previous_rows anyarray, persisted_rows anyarray) RETURNS jsonb
AS $$
DECLARE
    dimensions text;
    keys jsonb;
BEGIN
    SELECT string_agg(format('%I', field_name), ', ' ORDER BY attnum) INTO dimensions
    FROM a_type_field_map WHERE owner_id = in_type_id AND field_typ = 'd';
    EXECUTE format('SELECT jsonb_agg(to_jsonb(k)) FROM (SELECT %1$s FROM unnest($1) UNION SELECT %1$s FROM unnest($2)) k',
        coalesce(dimensions, 'true AS _singleton')) INTO keys USING previous_rows,persisted_rows;
    CALL a_lock_written_dimensions(in_type_id,keys);
    RETURN keys;
END;
$$ LANGUAGE plpgsql;

-- Physical identity includes period. Slice identity does not. Derive both
-- from the typed rows, in stable field-id order. The separate group key
-- below can omit dimensions and must protect even an empty replacement.
CREATE OR REPLACE FUNCTION a_info_resources(target text,prior anyarray,candidate anyarray,incoming jsonb DEFAULT NULL)
RETURNS bigint[] LANGUAGE plpgsql AS $$
DECLARE dims text; period_col text; ids bigint[]; projection text; rows_sql text;
BEGIN
    SELECT coalesce(string_agg(format('r.%I',field_name),',' ORDER BY field_id)
            FILTER(WHERE field_typ='d'),''),max(format('r.%I',field_name)) FILTER(WHERE field_id='-13')
        INTO dims,period_col FROM a_type_field_map WHERE owner_id=target;
    projection:=format('SELECT jsonb_build_array(%s) v,jsonb_build_array(%s) d FROM ',
        concat_ws(',',period_col,nullif(dims,'')),dims);
    IF incoming IS NULL THEN
        rows_sql:=projection||'unnest($3) r UNION ALL '||projection||'unnest($4) r';
    ELSE
        -- The admitted proposal uses local SQL column names. Pass it through
        -- the real row type for the same timestamps, scales and union arms.
        SELECT projection||format('jsonb_populate_recordset(NULL::%s,$2) r',class_oid::regclass)
            INTO STRICT rows_sql FROM a_type_map WHERE id=target AND typ='md_independent_info_register';
    END IF;
    EXECUTE format('SELECT array_agg(DISTINCT a_tx_key(34,$1,v))%s FROM (%s) keys',
        CASE WHEN period_col IS NULL THEN '' ELSE '||array_agg(DISTINCT a_tx_key(35,$1,d))' END,rows_sql)
        INTO ids USING 'independent:'||target,incoming,prior,candidate;
    RETURN ids;
END $$;

-- Deletion must be excluded before it enumerates a master's dependent
-- rows. The physical FOR KEY SHARE comes later, after the whole group is
-- reserved. Otherwise a packet replacing both master and group could own
-- the group while the local writer already owns the master's row.
CREATE OR REPLACE FUNCTION a_info_master_keys(target text,entries jsonb)
RETURNS bigint[] LANGUAGE plpgsql STABLE AS $$
DECLARE ids bigint[];
BEGIN
    SELECT array_agg(DISTINCT a_tx_key(25,'master',to_jsonb(m.ref))) INTO ids FROM (
        SELECT (CASE WHEN f.field_type_t_typ='c' THEN v->f.field_name->>'r'
            ELSE v->>f.field_name END)::uuid AS ref
        FROM a_type_field_map f CROSS JOIN LATERAL jsonb_array_elements(entries) v
        WHERE f.owner_id=target AND f.field_typ='d' AND f.is_master AND f.field_type_t_typ IN ('c','f','u')
    ) m JOIN a_type_map t ON t.id='1'||right(m.ref::text,4)
    WHERE m.ref>'00000000-0000-0000-0000-00000000ffff'::uuid AND t.typ NOT IN ('md_enum','md_site');
    RETURN ids;
END $$;

CREATE OR REPLACE PROCEDURE a_lock_info_keys(target text,prior anyarray,candidate anyarray,
    loading boolean,replacement jsonb DEFAULT NULL,writing boolean DEFAULT true) LANGUAGE plpgsql AS $$
DECLARE groups_in jsonb[]; ids bigint[]; masters bigint[]; has_master boolean;
BEGIN
    has_master:=writing AND EXISTS(SELECT FROM a_type_field_map WHERE owner_id=target AND field_typ='d' AND is_master);
    IF has_master THEN
        SELECT a_info_master_keys(target,jsonb_agg(to_jsonb(r))) INTO masters FROM unnest(candidate) r;
        IF masters IS NOT NULL THEN
            CALL a_exchange_targets(ARRAY[target]);
            PERFORM a_tx_locks('{}',masters);
        END IF;
    END IF;
    IF EXISTS (SELECT FROM a_exchange_plan_content WHERE target_type_id=target) THEN
        SELECT array_agg(DISTINCT a_exchange_key_of(target,v)) INTO groups_in
        FROM (SELECT to_jsonb(o) v FROM unnest(prior) o UNION ALL SELECT to_jsonb(n) FROM unnest(candidate) n) rows_in;
        IF replacement IS NOT NULL THEN groups_in:=array_append(groups_in,replacement); END IF;
        CALL a_exchange_write_keys(target,groups_in,loading,true);
    END IF;
    ids:=a_info_resources(target,prior,candidate);
    PERFORM a_tx_locks(ids);
    PERFORM a_tx_check(ids);
    PERFORM a_lock_independent_slice_keys(target,prior,candidate);
    IF has_master THEN CALL a_lock_independent_master_refs(target,candidate,coalesce(loading,false)); END IF;
END $$;
REVOKE ALL ON FUNCTION a_info_master_keys(text,jsonb),a_info_resources(text,anyarray,anyarray,jsonb) FROM PUBLIC,r1_runtime;
REVOKE ALL ON PROCEDURE a_lock_info_keys(text,anyarray,anyarray,boolean,jsonb,boolean) FROM PUBLIC,r1_runtime;

CREATE OR REPLACE PROCEDURE a_refresh_independent_register_slices(in_type_id text, previous_rows anyarray, persisted_rows anyarray)
LANGUAGE plpgsql AS $$
DECLARE keys jsonb := a_lock_independent_slice_keys(in_type_id, previous_rows, persisted_rows);
BEGIN
    IF keys IS NOT NULL THEN CALL a_call_rebuild_register_auxiliary(in_type_id, keys); END IF;
END $$;

-- Coordinate writes to independent registers that declare master$ dimensions with
-- direct object deletion on those masters. For each deletable master reference,
-- acquire the shared master lock before FOR KEY SHARE (matching deletion's
-- master -> FOR UPDATE order) and raise 40001 under repeatable
-- read/serializable if the owner was concurrently deleted. Published md_enum
-- members in mixed unions skip locking because enumerations are never deleted.
CREATE OR REPLACE PROCEDURE a_lock_independent_master_refs(
    in_type_id text, in_candidate anyarray, in_load_mode boolean DEFAULT false
) LANGUAGE plpgsql AS $$
DECLARE
    select_parts text[] := '{}';
    fm record;
    master_ref uuid;
    target_type_id text;
    target_typ a_type_typ;
    target_table name;
    exists_flag integer;
BEGIN
    FOR fm IN
        SELECT field_name, field_type_t_typ
          FROM a_type_field_map
         WHERE owner_id = in_type_id AND field_typ = 'd' AND is_master
         ORDER BY attnum
    LOOP
        IF fm.field_type_t_typ IN ('f', 'u') THEN
            select_parts := select_parts || format(
                'SELECT %1$I::uuid AS master_ref FROM %2$s WHERE %1$I IS NOT NULL AND %1$I::uuid > ''00000000-0000-0000-0000-00000000ffff''::uuid',
                fm.field_name, 'unnest($1)');
        ELSIF fm.field_type_t_typ = 'c' THEN
            select_parts := select_parts || format(
                'SELECT ((%1$I).r)::uuid AS master_ref FROM %2$s WHERE ((%1$I).r) IS NOT NULL AND ((%1$I).r)::uuid > ''00000000-0000-0000-0000-00000000ffff''::uuid',
                fm.field_name, 'unnest($1)');
        END IF;
    END LOOP;
    IF cardinality(select_parts) = 0 THEN RETURN; END IF;
    FOR master_ref IN EXECUTE format(
        'SELECT DISTINCT master_ref FROM (%s) m ORDER BY master_ref',
        array_to_string(select_parts, ' UNION ALL ')) USING in_candidate
    LOOP
        target_type_id := a_www_persistent_type_id(master_ref);
        SELECT tm.typ, tm.type_name INTO target_typ, target_table
          FROM a_type_map tm
         WHERE tm.id = target_type_id AND tm.t_typ = 't'
           AND tm.typ IN ('md_catalog', 'md_document', 'md_characteristic_type_plan', 'md_chart_of_accounts', 'md_enum', 'md_site', 'md_exchange_plan');
        IF target_table IS NULL THEN
            RAISE EXCEPTION 'Master object type is unavailable';
        END IF;
        IF target_typ IN ('md_enum', 'md_site') THEN
            IF NOT coalesce(in_load_mode, false) THEN
                EXECUTE format('SELECT 1 FROM %I.%I WHERE "ref$" = $1', current_schema(), target_table)
                    INTO exists_flag USING master_ref;
                IF exists_flag IS NULL THEN
                    RAISE EXCEPTION 'Master object does not exist';
                END IF;
            END IF;
            CONTINUE;
        END IF;
        PERFORM a_tx_lock(a_tx_key(25,'master',to_jsonb(master_ref)),true);
        -- A node can be deleted with its master rows, then still be
        -- referenced by a new register entry. The lock orders the cascade.
        IF NOT coalesce(in_load_mode, false) AND target_typ<>'md_exchange_plan' THEN
            EXECUTE format('SELECT 1 FROM %I.%I WHERE "ref$" = $1 FOR KEY SHARE', current_schema(), target_table)
                INTO exists_flag USING master_ref;
            IF exists_flag IS NULL THEN
                RAISE EXCEPTION 'Master object does not exist';
            END IF;
        END IF;
    END LOOP;
END $$;

CREATE OR REPLACE PROCEDURE a_touch_independent_master_guards(in_type_id text, in_candidate anyarray)
LANGUAGE plpgsql AS $$
DECLARE
    select_parts text[] := '{}';
    fm record;
    guard_row record;
BEGIN
    FOR fm IN
        SELECT field_name, field_type_t_typ
          FROM a_type_field_map
         WHERE owner_id = in_type_id AND field_typ = 'd' AND is_master
         ORDER BY attnum
    LOOP
        IF fm.field_type_t_typ IN ('f', 'u') THEN
            select_parts := select_parts || format(
                'SELECT %1$I::uuid AS master_ref, (SELECT a_tx_seat()) AS slot FROM %2$s r WHERE %1$I IS NOT NULL AND %1$I::uuid > ''00000000-0000-0000-0000-00000000ffff''::uuid',
                fm.field_name, 'unnest($1)');
        ELSIF fm.field_type_t_typ = 'c' THEN
            select_parts := select_parts || format(
                'SELECT ((%1$I).r)::uuid AS master_ref, (SELECT a_tx_seat()) AS slot FROM %2$s r WHERE ((%1$I).r) IS NOT NULL AND ((%1$I).r)::uuid > ''00000000-0000-0000-0000-00000000ffff''::uuid',
                fm.field_name, 'unnest($1)');
        END IF;
    END LOOP;
    IF cardinality(select_parts) = 0 THEN RETURN; END IF;
    FOR guard_row IN EXECUTE format(
        'SELECT DISTINCT master_ref, slot FROM (%s) g ORDER BY master_ref, slot',
        array_to_string(select_parts, ' UNION ALL ')) USING in_candidate
    LOOP
        IF NOT EXISTS (
            SELECT FROM a_type_map tm
             WHERE tm.id = a_www_persistent_type_id(guard_row.master_ref)
               AND tm.t_typ = 't'
               AND tm.typ IN ('md_catalog', 'md_document', 'md_characteristic_type_plan', 'md_chart_of_accounts', 'md_exchange_plan')
        ) THEN
            CONTINUE;
        END IF;
        INSERT INTO a_register_master_guard(register_id, master_ref, slot)
        VALUES (in_type_id, guard_row.master_ref, guard_row.slot)
        ON CONFLICT (register_id, master_ref, slot) DO UPDATE SET slot = excluded.slot
        WHERE a_register_master_guard.xmin <> pg_current_xact_id()::xid;
    END LOOP;
END $$;
REVOKE ALL ON PROCEDURE a_lock_independent_master_refs(text,anyarray,boolean),
    a_touch_independent_master_guards(text,anyarray) FROM PUBLIC, r1_runtime;

-- The dispatcher returns only the editable argument. Incoming snapshots remain
-- local to the writer, even when a subscriber assigns to its own IN parameters.
CREATE PROCEDURE a_register_before_handlers(
    IN ctx a_ctx, INOUT result a_result, INOUT write_ctx a_register_before_write_ctx,
    IN handlers text[], IN old_rows anyarray, INOUT new_rows anyarray, IN removing boolean
) LANGUAGE plpgsql AS $body$
DECLARE trigger_name text; outcome record;
BEGIN
    FOREACH trigger_name IN ARRAY handlers LOOP
        IF trigger_name !~ '^event_[a-z][a-z0-9_$]*$' THEN RAISE EXCEPTION 'Invalid register BeforeWrite handler'; END IF;
        EXECUTE format('SELECT * FROM %I.a_register_before_write_trigger_dispatch($1,$2,$3,$4,$5,$6)',current_schema())
            INTO STRICT outcome USING trigger_name,ctx,result,write_ctx,old_rows,CASE WHEN removing THEN NULL ELSE new_rows END;
        result:=outcome.result;
        IF result.failed THEN RETURN; END IF;
        IF jsonb_typeof(outcome.write_state) IS DISTINCT FROM 'object' THEN
            RAISE EXCEPTION 'Invalid register write state returned by %',trigger_name;
        END IF;
        write_ctx.write_state:=outcome.write_state;
        IF removing THEN
            IF outcome.in_new_rows IS NOT NULL THEN RAISE EXCEPTION 'Delete cannot supply register candidates'; END IF;
        ELSE
            new_rows:=outcome.in_new_rows;
            IF new_rows IS NULL OR array_ndims(new_rows)>1 OR array_lower(new_rows,1)<>1 THEN
                RAISE EXCEPTION 'BeforeWrite must return a one-dimensional register array';
            END IF;
        END IF;
    END LOOP;
END $body$;
REVOKE ALL ON PROCEDURE a_register_before_handlers(a_ctx,a_result,a_register_before_write_ctx,text[],anyarray,anyarray,boolean)
    FROM PUBLIC,r1_runtime;

CREATE PROCEDURE a_register_after_handlers(
    IN ctx a_ctx, INOUT result a_result, INOUT write_ctx a_register_on_write_ctx,
    IN handlers text[], IN old_rows anyarray, IN stored_rows anyarray, INOUT memory_rows anyarray
) LANGUAGE plpgsql AS $body$
DECLARE trigger_name text; outcome record;
BEGIN
    FOREACH trigger_name IN ARRAY handlers LOOP
        IF trigger_name !~ '^event_[a-z][a-z0-9_$]*$' THEN RAISE EXCEPTION 'Invalid register OnWrite handler'; END IF;
        EXECUTE format('SELECT * FROM %I.a_register_on_write_trigger_dispatch($1,$2,$3,$4,$5,$6,$7)',current_schema())
            INTO STRICT outcome USING trigger_name,ctx,result,write_ctx,old_rows,stored_rows,memory_rows;
        result:=outcome.result;
        IF result.failed THEN RETURN; END IF;
        IF jsonb_typeof(outcome.write_state) IS DISTINCT FROM 'object' THEN
            RAISE EXCEPTION 'Invalid register write state returned by %',trigger_name;
        END IF;
        write_ctx.write_state:=outcome.write_state;
        IF memory_rows IS NOT NULL THEN
            memory_rows:=outcome.in_memory_rows;
            IF memory_rows IS NULL OR array_ndims(memory_rows)>1 OR array_lower(memory_rows,1)<>1 THEN
                RAISE EXCEPTION 'OnWrite must return a one-dimensional local register array';
            END IF;
        END IF;
    END LOOP;
END $body$;
REVOKE ALL ON PROCEDURE a_register_after_handlers(a_ctx,a_result,a_register_on_write_ctx,text[],anyarray,anyarray,anyarray)
    FROM PUBLIC,r1_runtime;

DROP PROCEDURE IF EXISTS a_call_json_info_register CASCADE;
CREATE PROCEDURE a_call_json_info_register(
    IN ctx a_ctx, INOUT result a_result,
    IN in_type_id text, IN in_operation text, IN in_rows jsonb, IN in_filter jsonb,
    INOUT out_data jsonb,
    IN in_params jsonb DEFAULT NULL, IN in_load_mode boolean DEFAULT false
) AS
$$
DECLARE tab regclass; reply record;
BEGIN
    out_data:='[]';
    IF result.failed THEN RETURN; END IF;
    SELECT class_oid INTO tab FROM a_type_map
        WHERE id=in_type_id AND t_typ='t' AND left(id,1)='1' AND typ='md_independent_info_register';
    IF tab IS NULL THEN
        CALL a_log_error(result.msg,result.failed,'Expected a published independent information register');
        RETURN;
    END IF;
    -- Resolve the physical composite once. PL/pgSQL specializes the body per array type.
    EXECUTE format('CALL %I.a_typed_info_register(ARRAY[]::%s[],$1,$2,$3,$4,$5,$6,$7,$8,$9)',current_schema(),tab)
        INTO STRICT reply USING ctx,result,in_type_id,in_operation,in_rows,in_filter,out_data,in_params,in_load_mode;
    result:=reply.result;
    out_data:=reply.out_data;
END;
$$ LANGUAGE plpgsql;

DROP PROCEDURE IF EXISTS a_typed_info_register CASCADE;
CREATE PROCEDURE a_typed_info_register(
    IN empty_rows anyarray,
    IN ctx a_ctx, INOUT result a_result,
    IN in_type_id text, IN in_operation text, IN in_rows jsonb, IN in_filter jsonb,
    INOUT out_data jsonb,
    IN in_params jsonb DEFAULT NULL, IN in_load_mode boolean DEFAULT false
) AS
$$
DECLARE
    register_type record;
    field record;
    input_row jsonb;
    row_json jsonb;
    columns_sql text[] := '{}';
    row_columns_sql text[] := '{}';
    keys_sql text[] := '{}';
    updates_sql text[] := '{}';
    matches_sql text[] := '{}';
    filter_sql text[] := '{}';
    values_sql text[];
    rows_sql text[] := '{}';
    key_ids text[] := '{}';
    dimension_checks text := '';
    empty_dimension text;
    duplicate_keys boolean;
    output_expr text;
    statement text;
    row_count integer;
    input_count integer;
    before_ctx a_register_before_write_ctx;
    on_ctx a_register_on_write_ctx;
    previous_rows empty_rows%TYPE:=empty_rows;
    proposed_rows empty_rows%TYPE:=empty_rows;
    persisted_rows empty_rows%TYPE:=empty_rows;
    memory_rows empty_rows%TYPE;
    physical_fields text;
    chunk_rows empty_rows%TYPE;
    parsed_count integer := 0;
    need_input_keys boolean;
    input_keys jsonb[] := '{}';
    original_keys jsonb := '[]'::jsonb;
    final_keys jsonb := '[]'::jsonb;
    guard_stack text;
    guard_key text;
    replacement jsonb;
    replacement_snapshot jsonb;
    event_operation text;
    failure_stage text := 'request validation';
BEGIN
    out_data := '[]';
    IF result.failed THEN RETURN; END IF;
    IF in_operation <> 'read' THEN CALL a_exchange_barrier(); END IF;
    SELECT * INTO register_type FROM a_type_map
    WHERE id = in_type_id AND left(id, 1) = '1' AND typ = 'md_independent_info_register' AND t_typ = 't';
    IF NOT FOUND THEN RAISE EXCEPTION 'Expected a published independent information register'; END IF;
    IF in_operation NOT IN ('read', 'write', 'delete') OR in_operation IS NULL THEN
        RAISE EXCEPTION 'Unknown independent information register operation';
    END IF;
    IF jsonb_typeof(in_rows) IS DISTINCT FROM 'array' OR jsonb_typeof(in_filter) IS DISTINCT FROM 'object' THEN
        RAISE EXCEPTION 'Register operation requires a record array and an equality filter';
    END IF;
    IF in_operation = 'read' AND in_rows <> '[]' OR in_operation <> 'read' AND in_filter <> '{}' THEN
        RAISE EXCEPTION 'Read accepts only a filter; write/delete accept only explicit records';
    END IF;
    IF in_operation <> 'read' THEN
        replacement:=a_exchange_replacement(in_type_id);
        IF replacement IS NOT NULL AND (in_load_mode IS NOT TRUE OR in_operation<>'write') THEN
            RAISE EXCEPTION 'exchange_replacement_phase';
        END IF;
        EXECUTE format('LOCK TABLE %I.%I IN ROW EXCLUSIVE MODE',current_schema(),register_type.type_name);
    END IF;
    IF in_filter ? '-13' AND register_type.register_periodicity IS NOT NULL THEN
        in_filter := a_info_register_period_row(in_filter, register_type.register_periodicity);
    END IF;
    FOR field IN SELECT * FROM a_type_field_map WHERE owner_id = in_type_id ORDER BY (field_id = '-13') DESC, attnum LOOP
        columns_sql := columns_sql || format('%I', field.field_name);
        IF field.field_typ = 'd' OR field.field_id = '-13' THEN
            key_ids := key_ids || field.field_id;
            keys_sql := keys_sql || format('%I', field.field_name);
            matches_sql := matches_sql || format('target.%1$I = source.%1$I', field.field_name);
            IF field.deny_incomplete_values AND in_operation='write' AND in_load_mode IS NOT TRUE THEN
                dimension_checks := dimension_checks || a_register_dimension_clause(
                    field.field_type_typ,field.field_type_id,field.field_name);
            END IF;
        ELSE
            updates_sql := updates_sql || format('%1$I = EXCLUDED.%1$I', field.field_name);
        END IF;
        IF in_filter ? field.field_id THEN
            IF field.field_typ <> 'd' AND field.field_id <> '-13' THEN RAISE EXCEPTION 'Register filter accepts only dimensions'; END IF;
            filter_sql := filter_sql || format('target.%I = %s', field.field_name,
                CASE WHEN field.field_id = '-13' THEN format('%L::timestamp', in_filter ->> '-13') ELSE
                    a_conf_json_value_sql('field', field.field_type_id, field.field_typ, in_filter -> field.field_id) END);
        END IF;
    END LOOP;
    IF cardinality(keys_sql) = 0 THEN RAISE EXCEPTION 'Independent information register has no dimensions'; END IF;
    IF EXISTS (SELECT 1 FROM jsonb_object_keys(in_filter) id WHERE NOT id = ANY(key_ids)) THEN
        RAISE EXCEPTION 'Register filter contains unknown or unavailable field ids';
    END IF;
    output_expr := a_conf_full_json_expr(in_type_id, 'target', false);
    IF in_operation = 'read' THEN
        statement := format('SELECT count(*)::integer, coalesce(jsonb_agg(row_data), ''[]''::jsonb) FROM (
            SELECT %s AS row_data FROM %I.%I AS target %s ORDER BY %s
        ) AS rows', output_expr, current_schema(), register_type.type_name,
            CASE WHEN cardinality(filter_sql) > 0 THEN 'WHERE ' || array_to_string(filter_sql, ' AND ') ELSE '' END,
            array_to_string(keys_sql, ', '));
        SELECT q.row_count, q.rows INTO row_count, out_data
        FROM a_execute_rls_list_query(statement, NULL, current_schema()) q;
        RETURN;
    END IF;
    IF in_rows = '[]' AND replacement IS NULL THEN RETURN; END IF;
    event_operation:=CASE WHEN replacement IS NOT NULL AND in_rows='[]' THEN 'delete' ELSE in_operation END;
    IF in_operation = 'write' THEN
        CALL a_validate_characteristic_raw_rows(in_type_id, ctx.site, in_rows);
    END IF;
    row_columns_sql := CASE WHEN in_operation = 'delete' THEN keys_sql ELSE columns_sql END;
    input_count := jsonb_array_length(in_rows);
    need_input_keys:=replacement IS NULL
        AND (cardinality(register_type.before_write)>0 OR cardinality(register_type.on_write)>0);
    IF input_count>0 THEN
        -- Metadata places period first. Cast in the actual storage order, including key-only deletes.
        SELECT string_agg(CASE WHEN format('%I',attname)=ANY(row_columns_sql) THEN format('r.%I',attname)
            ELSE 'NULL' END,',' ORDER BY attnum) INTO physical_fields
        FROM pg_attribute WHERE attrelid=register_type.class_oid AND attnum>0 AND NOT attisdropped;
    END IF;
    FOR input_row IN SELECT value FROM jsonb_array_elements(in_rows) LOOP
        IF jsonb_typeof(input_row) IS DISTINCT FROM 'object' OR
            a_conf_ignored_json_field_count(in_type_id, NULL, input_row) > 0 THEN
            RAISE EXCEPTION 'Register record contains unknown, malformed, or unavailable field ids';
        END IF;
        IF NOT input_row ?& key_ids THEN RAISE EXCEPTION 'Register record must contain every dimension'; END IF;
        IF in_operation = 'delete' AND EXISTS (SELECT 1 FROM jsonb_object_keys(input_row) id WHERE NOT id = ANY(key_ids)) THEN
            RAISE EXCEPTION 'Register deletion accepts only complete dimension keys';
        END IF;
        input_row := a_info_register_period_row(input_row, register_type.register_periodicity);
        values_sql := '{}';
        FOR field IN
            SELECT * FROM a_type_field_map
             WHERE owner_id = in_type_id
               AND (in_operation <> 'delete' OR field_typ = 'd' OR field_id = '-13')
             ORDER BY (field_id = '-13') DESC, attnum
        LOOP
            values_sql := values_sql || a_conf_json_value_sql('field', field.field_type_id, field.field_typ, input_row -> field.field_id);
        END LOOP;
        rows_sql := rows_sql || ('(' || array_to_string(values_sql, ', ') || ')');
        IF need_input_keys THEN
            SELECT coalesce(jsonb_object_agg(entry.key, entry.value), '{}'::jsonb)
              INTO row_json
              FROM jsonb_each(input_row) entry
             WHERE entry.key = ANY(key_ids);
            input_keys := array_append(input_keys,row_json);
        END IF;
        -- Bound the size of VALUES. Only parsing is split. Locks, duplicate
        -- detection, callbacks, storage and exchange see one complete set.
        parsed_count:=parsed_count+1;
        IF parsed_count=input_count OR cardinality(rows_sql)>=512 THEN
            EXECUTE format('SELECT ARRAY(SELECT ROW(%s)::%s FROM (VALUES %s) r(%s))',
                physical_fields,register_type.class_oid::regclass,array_to_string(rows_sql,','),array_to_string(row_columns_sql,','))
                INTO chunk_rows;
            proposed_rows:=array_cat(proposed_rows,chunk_rows);
            rows_sql:='{}';
        END IF;
    END LOOP;
    IF need_input_keys THEN original_keys:=to_jsonb(input_keys); END IF;
    -- A replacement is a received record set. Its BeforeWrite can
    -- change or remove rows before uniqueness and filter validation.
    IF input_count>0 AND replacement IS NULL THEN
        EXECUTE format('SELECT EXISTS (SELECT 1 FROM unnest($1) GROUP BY %s HAVING count(*) > 1)',
            array_to_string(keys_sql, ', ')) INTO duplicate_keys USING proposed_rows;
        IF duplicate_keys THEN RAISE EXCEPTION 'Duplicate dimension key in register record set'; END IF;
    END IF;
    -- Load handlers may issue another set for the same register. Keep
    -- the recursion guard on the ordinary writer and editor.
    IF in_load_mode IS NOT TRUE THEN
        guard_key := '|' || in_type_id || '|';
        guard_stack := coalesce(current_setting('r1.independent_register_write_stack', true), '');
        IF position(guard_key IN guard_stack) > 0 THEN
            RAISE EXCEPTION 'Recursive write to the same independent information register is not allowed';
        END IF;
        PERFORM set_config('r1.independent_register_write_stack', guard_stack || guard_key, true);
    END IF;

    failure_stage := 'typed record-set preparation';
    CALL a_lock_info_keys(in_type_id,previous_rows,proposed_rows,in_load_mode,replacement,in_operation='write');
    IF replacement IS NOT NULL THEN
        EXECUTE format('SELECT ARRAY(SELECT target FROM %I.%I target WHERE %s FOR UPDATE OF target)',
            current_schema(),register_type.type_name,a_exchange_match(in_type_id)) INTO previous_rows USING replacement;
        CALL a_lock_info_keys(in_type_id,previous_rows,proposed_rows,in_load_mode,replacement);
        -- Write(true) still invokes both handlers for an unchanged set.
        EXECUTE format('SELECT coalesce(jsonb_agg((SELECT jsonb_object_agg(key,value) FROM jsonb_each(%s)
                WHERE key=ANY($1)) ORDER BY a_exchange_local_order($2,to_jsonb(target))),''[]'') FROM unnest($3) target',
            output_expr) INTO original_keys USING key_ids,in_type_id,previous_rows;
    ELSE
        EXECUTE format('SELECT ARRAY(SELECT target FROM %I.%I target JOIN unnest($1) source ON %s FOR UPDATE OF target)',
            current_schema(),register_type.type_name,array_to_string(matches_sql,' AND ')) INTO previous_rows USING proposed_rows;
    END IF;

    CALL a_exchange_begin_scope(ctx,in_type_id,in_load_mode,replacement);
    failure_stage := 'BeforeWrite';
    before_ctx.operation := event_operation;
    before_ctx.type_id := in_type_id;
    before_ctx.write_state := '{}'::jsonb;
    before_ctx.recorder := NULL;
    before_ctx.params := in_params;
    before_ctx.load_mode := coalesce(in_load_mode, false);
    before_ctx.original_keys := original_keys;
    CALL a_register_before_handlers(ctx,result,before_ctx,register_type.before_write,previous_rows,proposed_rows,in_operation='delete');
    IF result.failed THEN RAISE EXCEPTION 'Register lifecycle rejected the operation'; END IF;

    failure_stage := 'candidate validation';
    IF in_operation = 'write' THEN
        IF register_type.register_periodicity IS NOT NULL AND cardinality(register_type.before_write) > 0 THEN
            EXECUTE format('SELECT ARRAY(SELECT jsonb_populate_record(r,jsonb_build_object(''period$'',date_trunc(%L,r."period$")))
                FROM unnest($1) r)',register_type.register_periodicity) INTO proposed_rows USING proposed_rows;
        END IF;
        row_count:=cardinality(proposed_rows);
        IF replacement IS NULL AND row_count <> input_count THEN
            RAISE EXCEPTION 'BeforeWrite must preserve register record-set cardinality';
        END IF;
        EXECUTE format('SELECT EXISTS (SELECT 1 FROM unnest($1) GROUP BY %s HAVING count(*) > 1)',
            array_to_string(keys_sql, ', ')) INTO duplicate_keys USING proposed_rows;
        IF duplicate_keys THEN RAISE EXCEPTION 'BeforeWrite produced duplicate register dimension keys'; END IF;
        FOR field IN SELECT * FROM a_type_field_map WHERE owner_id = in_type_id AND (field_typ = 'd' OR field_id = '-13') ORDER BY (field_id = '-13') DESC, attnum LOOP
            EXECUTE format('SELECT EXISTS (SELECT 1 FROM unnest($1) WHERE %I IS NULL)',field.field_name)
                INTO duplicate_keys USING proposed_rows;
            IF duplicate_keys THEN RAISE EXCEPTION 'BeforeWrite produced a null register dimension'; END IF;
        END LOOP;
        IF dimension_checks <> '' THEN
            EXECUTE format('SELECT missing FROM (SELECT CASE %s END AS missing FROM unnest($1) AS source) checked '
                'WHERE missing IS NOT NULL LIMIT 1',dimension_checks)
                INTO empty_dimension USING proposed_rows;
            IF empty_dimension IS NOT NULL THEN
                RAISE EXCEPTION 'Register %.% cannot be empty', register_type.type_name,empty_dimension USING ERRCODE='23514';
            END IF;
        END IF;
        IF in_load_mode THEN
            CALL a_check_loaded_characteristic_access(in_type_id, ctx.site, proposed_rows);
        ELSE
            CALL a_validate_characteristic_assignments(in_type_id, ctx.site, proposed_rows);
        END IF;
    END IF;

    CALL a_exchange_guard_group(in_type_id,proposed_rows);
    IF replacement IS NOT NULL THEN
        -- A nested write in BeforeWrite can add, remove or replace rows
        -- independently of changes to the candidate. Diff against the
        -- current locked group, including the keys added by that write.
        IF cardinality(register_type.before_write)>0 THEN
            EXECUTE format('SELECT ARRAY(SELECT target FROM %I.%I target WHERE %s FOR UPDATE OF target)',
                current_schema(),register_type.type_name,a_exchange_match(in_type_id)) INTO previous_rows USING replacement;
        END IF;
        CALL a_lock_info_keys(in_type_id,previous_rows,proposed_rows,in_load_mode,replacement);
        SELECT coalesce(jsonb_agg(to_jsonb(c) ORDER BY to_jsonb(c)),'[]') INTO replacement_snapshot FROM unnest(proposed_rows) c;
        CALL a_exchange_recheck_group(ctx,in_type_id,replacement_snapshot);
    ELSIF in_operation = 'write' AND cardinality(register_type.before_write)>0 THEN
        CALL a_lock_info_keys(in_type_id,previous_rows,proposed_rows,in_load_mode);
        EXECUTE format('SELECT ARRAY(SELECT target FROM %I.%I target JOIN unnest($1) source ON %s FOR UPDATE OF target)',
            current_schema(),register_type.type_name,array_to_string(matches_sql,' AND ')) INTO previous_rows USING proposed_rows;
    END IF;
    IF in_operation = 'write' THEN
        CALL a_touch_independent_master_guards(in_type_id, proposed_rows);
    END IF;
    failure_stage := 'trusted DML';
    IF replacement IS NOT NULL THEN
        -- Compute one symmetric difference after validation, keeping unchanged
        -- rows (and their xmin) intact. Use complete physical keys for removal.
        EXECUTE format('DELETE FROM %I.%I target USING unnest($1) source WHERE %s AND
            NOT EXISTS (SELECT FROM unnest($2) candidate WHERE %s)',current_schema(),register_type.type_name,
            array_to_string(matches_sql,' AND '),
            replace(array_to_string(matches_sql,' AND '),'source.','candidate.')) USING previous_rows,proposed_rows;
        IF cardinality(updates_sql)=0 THEN
            updates_sql:=ARRAY[keys_sql[1]||' = EXCLUDED.'||keys_sql[1]];
        END IF;
        EXECUTE format('INSERT INTO %I.%I (%s) SELECT %s FROM unnest($1) source WHERE NOT EXISTS
            (SELECT FROM unnest($2) target WHERE %s AND to_jsonb(target)=to_jsonb(source))
            ON CONFLICT (%s) DO UPDATE SET %s',current_schema(),register_type.type_name,
            array_to_string(columns_sql,','),array_to_string(columns_sql,','),
            array_to_string(matches_sql,' AND '),array_to_string(keys_sql,','),array_to_string(updates_sql,',')) USING proposed_rows,previous_rows;
        EXECUTE format('SELECT ARRAY(SELECT target FROM %I.%I target WHERE %s)',
            current_schema(),register_type.type_name,a_exchange_match(in_type_id)) INTO persisted_rows USING replacement;
    ELSIF in_operation = 'write' THEN
        IF cardinality(updates_sql) = 0 THEN
            -- A dimensions-only association still returns its row on an idempotent write.
            updates_sql := ARRAY[keys_sql[1] || ' = EXCLUDED.' || keys_sql[1]];
        END IF;
        statement := format('WITH written AS (
            INSERT INTO %I.%I (%s) SELECT %s FROM unnest($1) ON CONFLICT (%s) DO UPDATE SET %s RETURNING *
        ) SELECT ARRAY(SELECT w::%s FROM written w)',
            current_schema(), register_type.type_name, array_to_string(columns_sql, ', '),
            array_to_string(columns_sql, ', '), array_to_string(keys_sql, ', '),
            array_to_string(updates_sql, ', '), register_type.class_oid::regclass);
    ELSE
        statement := format('WITH removed AS (
            DELETE FROM %I.%I AS target USING unnest($1) AS source
            WHERE %s RETURNING target.*
        ) SELECT ARRAY(SELECT r::%s FROM removed r)',
            current_schema(), register_type.type_name, array_to_string(matches_sql, ' AND '), register_type.class_oid::regclass);
    END IF;
    IF replacement IS NULL THEN EXECUTE statement INTO persisted_rows USING proposed_rows; END IF;
    EXECUTE format('SELECT coalesce(jsonb_agg(%s ORDER BY %s), ''[]''::jsonb) FROM unnest($2) target',
        output_expr,CASE WHEN replacement IS NULL THEN array_to_string(keys_sql, ', ')
            ELSE 'a_exchange_local_order($1,to_jsonb(target))' END) INTO out_data USING in_type_id,persisted_rows;
    IF in_operation = 'write' AND cardinality(register_type.on_write)>0 THEN
        SELECT coalesce(jsonb_agg((SELECT coalesce(jsonb_object_agg(entry.key,entry.value),'{}'::jsonb)
            FROM jsonb_each(r.value) entry WHERE entry.key=ANY(key_ids)) ORDER BY r.ordinality),'[]'::jsonb)
        INTO final_keys FROM jsonb_array_elements(out_data) WITH ORDINALITY r;
    END IF;

    PERFORM a_tx_mark(a_info_resources(in_type_id,previous_rows,persisted_rows));
    IF register_type.register_periodicity IS NOT NULL THEN
        CALL a_refresh_independent_register_slices(in_type_id, previous_rows, persisted_rows);
    END IF;
    failure_stage := 'OnWrite';
    on_ctx.operation := event_operation;
    on_ctx.type_id := in_type_id;
    on_ctx.write_state := before_ctx.write_state;
    on_ctx.recorder := NULL;
    on_ctx.params := in_params;
    on_ctx.load_mode := coalesce(in_load_mode, false);
    on_ctx.original_keys := original_keys;
    on_ctx.final_keys := final_keys;
    CALL a_register_after_handlers(ctx,result,on_ctx,register_type.on_write,previous_rows,persisted_rows,memory_rows);
    IF result.failed THEN RAISE EXCEPTION 'Register lifecycle rejected the operation'; END IF;

    IF EXISTS (SELECT FROM a_exchange_plan_content WHERE target_type_id=in_type_id) THEN
        CALL a_exchange_groups_changed(in_type_id,to_jsonb(previous_rows),
            CASE WHEN in_operation='delete' THEN '[]'::jsonb ELSE to_jsonb(persisted_rows) END);
    END IF;
    CALL a_exchange_end_scope(in_type_id);
    IF guard_stack IS NOT NULL THEN
        PERFORM set_config('r1.independent_register_write_stack', guard_stack, true);
    END IF;
EXCEPTION WHEN serialization_failure OR deadlock_detected THEN
    RAISE;
WHEN others THEN
    -- The statement/subtransaction is atomic, including a failure anywhere in a record set.
    out_data := '[]';
    CALL a_log_debug(result.msg, ctx.is_debug, 'SQL Error:' || SQLSTATE || '-' || SQLERRM);
    IF result.failed IS NOT TRUE THEN CALL a_log_error(result.msg, result.failed, SQLERRM); END IF;
END;
$$ LANGUAGE plpgsql;
REVOKE ALL ON PROCEDURE a_typed_info_register(anyarray,a_ctx,a_result,text,text,jsonb,jsonb,jsonb,jsonb,boolean) FROM PUBLIC,r1_runtime;

-- The caller composes SQL only from the active descriptor map.  The browser
-- never supplies SQL, relation names, roles, or procedure names.  Ownership by
-- r1_runtime makes native table RLS and its INSERT/UPDATE/DELETE grants the
-- authority for the final user DML while the surrounding dispatcher remains
-- privileged for metadata lookup and lifecycle dispatch.
DROP FUNCTION IF EXISTS a_execute_rls_info_register_statement(text, text) CASCADE;
CREATE FUNCTION a_execute_rls_info_register_statement(
    in_sql text,
    in_schema text,
    OUT row_count integer,
    OUT rows jsonb
) RETURNS record AS
$$
BEGIN
    IF in_schema !~ '^[a-z][a-z0-9_]*$' THEN
        RAISE EXCEPTION 'Invalid information-register schema';
    END IF;
    PERFORM pg_catalog.set_config('search_path', pg_catalog.format('%I, pg_temp', in_schema), true);
    EXECUTE in_sql INTO row_count, rows;
END;
$$ LANGUAGE plpgsql
   SECURITY DEFINER
   SET search_path = pg_catalog, pg_temp;
-- PostgreSQL requires the new owner to have CREATE during ownership transfer.
-- Installation runs in one transaction; runtime must retain only schema USAGE.
DO $grant$ BEGIN EXECUTE format('GRANT CREATE ON SCHEMA %I TO r1_runtime', current_schema()); END; $grant$;
ALTER FUNCTION a_execute_rls_info_register_statement(text, text) OWNER TO r1_runtime;
DO $grant$ BEGIN EXECUTE format('REVOKE CREATE ON SCHEMA %I FROM r1_runtime', current_schema()); END; $grant$;
REVOKE ALL ON FUNCTION a_execute_rls_info_register_statement(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION a_execute_rls_info_register_statement(text, text) TO CURRENT_USER;

DROP FUNCTION IF EXISTS a_info_register_editor_key(text, jsonb) CASCADE;
CREATE FUNCTION a_info_register_editor_key(in_type_id text, in_row jsonb)
RETURNS jsonb AS
$$
DECLARE
    key_columns text;
    key_ids text[];
BEGIN
    -- Decode and encode the dimensions with the storage codecs. The same key
    -- can be derived from incoming wire values even after the row is deleted.
    SELECT string_agg(format('%s AS %I',a_conf_json_value_sql('field',f.field_type_id,f.field_typ,in_row->f.field_id),
               f.field_name),', ' ORDER BY f.attnum),array_agg(f.field_id) INTO key_columns,key_ids
      FROM a_type_field_map f WHERE f.owner_id=in_type_id AND (f.field_typ='d' OR f.field_id='-13');
    IF jsonb_typeof(in_row) IS DISTINCT FROM 'object' OR key_ids IS NULL OR NOT in_row ?& key_ids THEN
        RAISE EXCEPTION 'Register operation requires one complete dimension key';
    END IF;
    EXECUTE format('SELECT %s FROM (SELECT %s) k',a_conf_full_json_expr(in_type_id,'k',false,0,true),key_columns)
        INTO STRICT in_row;
    RETURN (SELECT coalesce(jsonb_object_agg(field.field_id,
        CASE
            WHEN field.field_type_typ='md_number' AND jsonb_typeof(in_row -> field.field_id) IN ('number','string')
                THEN to_jsonb(trim_scale((in_row ->> field.field_id)::numeric)::text)
            WHEN jsonb_typeof(in_row -> field.field_id) = 'number' THEN to_jsonb(in_row ->> field.field_id)
            WHEN field.field_type_typ = 'md_scalar_ref_union'
                 AND jsonb_typeof(in_row -> field.field_id) = 'array' THEN
                CASE WHEN jsonb_array_length(in_row -> field.field_id) = 2
                          AND in_row -> field.field_id -> 0 = '2'::jsonb
                          AND jsonb_typeof(in_row -> field.field_id -> 1) IN ('number','string')
                    THEN jsonb_build_array('2'::jsonb, to_jsonb(trim_scale((in_row -> field.field_id ->> 1)::numeric)::text))
                    ELSE in_row -> field.field_id END
            ELSE in_row -> field.field_id
        END), '{}'::jsonb)
    FROM a_type_field_map field
    WHERE field.owner_id = in_type_id AND (field.field_typ = 'd' OR field.field_id = '-13'));
END;
$$ LANGUAGE plpgsql STABLE;

DROP PROCEDURE IF EXISTS a_call_json_info_register_editor CASCADE;
CREATE PROCEDURE a_call_json_info_register_editor(
    IN ctx a_ctx,
    INOUT result a_result,
    IN in_type_id text,
    IN in_operation text,
    IN in_key jsonb,
    IN in_expected jsonb,
    IN in_candidate jsonb,
    INOUT out_data jsonb
) AS
$$
DECLARE tab regclass; reply record;
BEGIN
    out_data:=jsonb_build_object('rows','[]'::jsonb,'expected',NULL,'key',NULL);
    IF result.failed THEN RETURN; END IF;
    SELECT class_oid INTO tab FROM a_type_map
        WHERE id=in_type_id AND t_typ='t' AND left(id,1)='1' AND typ='md_independent_info_register';
    IF tab IS NULL THEN
        CALL a_log_error(result.msg,result.failed,'Independent information register is unavailable');
        RETURN;
    END IF;
    -- Resolve the physical composite once. PL/pgSQL specializes the body per array type.
    EXECUTE format('CALL %I.a_typed_info_register_editor(ARRAY[]::%s[],$1,$2,$3,$4,$5,$6,$7,$8)',current_schema(),tab)
        INTO STRICT reply USING ctx,result,in_type_id,in_operation,in_key,in_expected,in_candidate,out_data;
    result:=reply.result;
    out_data:=reply.out_data;
END;
$$ LANGUAGE plpgsql;

DROP PROCEDURE IF EXISTS a_typed_info_register_editor CASCADE;
CREATE PROCEDURE a_typed_info_register_editor(
    IN empty_rows anyarray,
    IN ctx a_ctx,
    INOUT result a_result,
    IN in_type_id text,
    IN in_operation text,
    IN in_key jsonb,
    IN in_expected jsonb,
    IN in_candidate jsonb,
    INOUT out_data jsonb
) AS
$$
DECLARE
    register_type record;
    field record;
    key_ids text[] := '{}';
    dimension_checks text := '';
    empty_dimension text;
    field_ids text[] := '{}';
    columns_sql text[] := '{}';
    key_matches_sql text[] := '{}';
    expected_matches_sql text[] := '{}';
    update_sql text[] := '{}';
    insert_values_sql text[] := '{}';
    relation_values_sql text[] := '{}';
    output_expr text;
    statement text;
    actual_rows jsonb := '[]'::jsonb;
    actual_old jsonb;
    candidate_json jsonb;
    stored_json jsonb;
    row_count integer := 0;
    before_ctx a_register_before_write_ctx;
    on_ctx a_register_on_write_ctx;
    previous_rows empty_rows%TYPE:=empty_rows;
    proposed_rows empty_rows%TYPE:=empty_rows;
    persisted_rows empty_rows%TYPE:=empty_rows;
    memory_rows empty_rows%TYPE;
    original_keys jsonb;
    final_keys jsonb;
    relation_count integer;
    failure_stage text := 'request validation';
    guard_stack text;
    guard_key text;
BEGIN
    out_data := jsonb_build_object('rows', '[]'::jsonb, 'expected', NULL, 'key', NULL);
    IF result.failed THEN RETURN; END IF;
    IF in_operation IN ('create','update','delete') THEN CALL a_exchange_barrier(); END IF;
    IF in_operation NOT IN ('load', 'load_for_edit', 'create', 'update', 'delete') OR in_operation IS NULL THEN
        CALL a_log_error(result.msg, result.failed, 'Unknown register editor operation');
        RETURN;
    END IF;
    SELECT * INTO register_type FROM a_type_map
     WHERE id = in_type_id AND left(id, 1) = '1' AND typ = 'md_independent_info_register' AND t_typ = 't';
    IF NOT FOUND THEN
        CALL a_log_error(result.msg, result.failed, 'Independent information register is unavailable');
        RETURN;
    END IF;

    IF in_operation IN ('create', 'update', 'delete') THEN
        EXECUTE format('LOCK TABLE %I.%I IN ROW EXCLUSIVE MODE',current_schema(),register_type.type_name); END IF;
    in_key := a_info_register_period_row(in_key, register_type.register_periodicity);
    FOR field IN SELECT * FROM a_type_field_map WHERE owner_id = in_type_id ORDER BY attnum LOOP
        field_ids := field_ids || field.field_id;
        columns_sql := columns_sql || format('%I', field.field_name);
        IF field.field_typ = 'd' OR field.field_id = '-13' THEN key_ids := key_ids || field.field_id; END IF;
    END LOOP;
    IF cardinality(key_ids) = 0 THEN RAISE EXCEPTION 'Independent information register has no dimensions'; END IF;
    IF jsonb_typeof(in_key) IS DISTINCT FROM 'object' OR
       NOT in_key ?& key_ids OR
       (SELECT count(*) FROM jsonb_object_keys(in_key)) <> cardinality(key_ids) OR
       EXISTS (SELECT 1 FROM jsonb_object_keys(in_key) id WHERE NOT id = ANY(key_ids)) THEN
        CALL a_log_error(result.msg, result.failed, 'Register operation requires one complete dimension key');
        RETURN;
    END IF;
    IF a_conf_ignored_json_field_count(in_type_id, NULL, in_key) > 0 THEN
        CALL a_log_error(result.msg, result.failed, 'Register key contains an unknown, malformed, or unavailable field');
        RETURN;
    END IF;
    IF in_operation = 'create' THEN
        IF jsonb_typeof(in_candidate) IS DISTINCT FROM 'object' OR NOT in_candidate ?& field_ids OR
           (SELECT count(*) FROM jsonb_object_keys(in_candidate)) <> cardinality(field_ids) OR
           a_conf_ignored_json_field_count(in_type_id, NULL, in_candidate) > 0 THEN
            CALL a_log_error(result.msg, result.failed, 'Register candidate must contain every available field exactly once');
            RETURN;
        END IF;
    ELSIF in_operation = 'update' THEN
        IF jsonb_typeof(in_candidate) IS DISTINCT FROM 'object' OR
           EXISTS (SELECT 1 FROM jsonb_object_keys(in_candidate) id WHERE NOT id = ANY(field_ids)) OR
           a_conf_ignored_json_field_count(in_type_id, NULL, in_candidate) > 0 THEN
            CALL a_log_error(result.msg, result.failed, 'Register update contains an unknown or unavailable field');
            RETURN;
        END IF;
    ELSIF in_candidate IS NOT NULL AND in_candidate <> 'null'::jsonb THEN
        CALL a_log_error(result.msg, result.failed, 'This register operation does not accept a candidate');
        RETURN;
    END IF;
    IF in_operation IN ('update', 'delete') THEN
        IF jsonb_typeof(in_expected) IS DISTINCT FROM 'string' THEN
            CALL a_log_error(result.msg, result.failed, 'Register update/delete requires an expected state token');
            RETURN;
        END IF;
    ELSIF in_expected IS NOT NULL AND in_expected <> 'null'::jsonb THEN
        CALL a_log_error(result.msg, result.failed, 'This register operation does not accept an expected state');
        RETURN;
    END IF;

    FOR field IN SELECT * FROM a_type_field_map WHERE owner_id = in_type_id ORDER BY attnum LOOP
        IF field.field_typ = 'd' OR field.field_id = '-13' THEN
            key_matches_sql := key_matches_sql || format('target.%I = %s', field.field_name,
                a_conf_json_value_sql('field', field.field_type_id, field.field_typ, in_key -> field.field_id));
        END IF;
    END LOOP;
    output_expr := a_conf_full_json_expr(in_type_id, 'target', false);
    IF in_operation IN ('update', 'delete') THEN
        expected_matches_sql := ARRAY[format('(%s)::text = %L', output_expr, in_expected #>> '{}')];
    END IF;
    -- Loading must depend only on Select RLS.  Locking here would also require
    -- UPDATE privileges for load/create/delete; update/delete instead repeat
    -- the complete expected state in their atomic final DML predicate below.
    statement := format('SELECT count(*)::integer, coalesce(jsonb_agg(row_data), ''[]''::jsonb) FROM (
        SELECT %s AS row_data FROM %I.%I AS target WHERE %s %s
    ) visible', output_expr, current_schema(), register_type.type_name, array_to_string(key_matches_sql, ' AND '),
        CASE WHEN in_operation='load_for_edit' THEN 'FOR KEY SHARE OF target' ELSE '' END);
    SELECT executed.row_count, executed.rows INTO row_count, actual_rows
      FROM a_execute_rls_info_register_statement(statement, current_schema()) executed;
    IF in_operation IN ('load','load_for_edit') THEN
        IF row_count <> 1 THEN
            CALL a_log_error(result.msg, result.failed, 'Register record is unavailable');
        ELSE
            out_data := jsonb_build_object('rows', actual_rows, 'expected', (actual_rows -> 0)::text,
                'key', a_info_register_editor_key(in_type_id, actual_rows -> 0));
        END IF;
        RETURN;
    END IF;
    IF in_operation IN ('update', 'delete') THEN
        IF row_count <> 1 THEN
            CALL a_log_error(result.msg, result.failed, 'Register record is unavailable or cannot be changed');
            RETURN;
        END IF;
        actual_old := actual_rows -> 0;
        IF actual_old::text IS DISTINCT FROM (in_expected #>> '{}') THEN
            CALL a_log_error(result.msg, result.failed, 'Register record was changed by another session. Reload or cancel.');
            RETURN;
        END IF;
        IF in_operation = 'update' THEN candidate_json := actual_old || in_candidate; END IF;
    ELSIF row_count <> 0 THEN
        -- Do not reveal whether the colliding row is hidden by a different Select policy.
        CALL a_log_error(result.msg, result.failed, 'Register record key is already in use');
        RETURN;
    END IF;

    guard_key := '|' || in_type_id || '|';
    guard_stack := coalesce(current_setting('r1.independent_register_write_stack', true), '');
    IF position(guard_key IN guard_stack) > 0 THEN
        CALL a_log_error(result.msg, result.failed,
            'Recursive write to the same independent information register is not allowed');
        RETURN;
    END IF;
    PERFORM set_config('r1.independent_register_write_stack', guard_stack || guard_key, true);

    failure_stage := 'typed record preparation';
    IF actual_old IS NOT NULL THEN
        relation_values_sql := '{}';
        FOR field IN SELECT * FROM a_type_field_map WHERE owner_id = in_type_id ORDER BY attnum LOOP
            relation_values_sql := relation_values_sql || a_conf_json_value_sql(
                'field', field.field_type_id, field.field_typ, actual_old -> field.field_id);
        END LOOP;
        EXECUTE format('SELECT ARRAY[ROW(%s)::%s]',array_to_string(relation_values_sql,','),register_type.class_oid::regclass)
            INTO previous_rows;
    END IF;
    IF in_operation IN ('create', 'update') THEN
        IF in_operation = 'create' THEN candidate_json := in_candidate; END IF;
        candidate_json := a_info_register_period_row(candidate_json, register_type.register_periodicity);
        CALL a_validate_characteristic_raw_rows(in_type_id, ctx.site, jsonb_build_array(candidate_json));
        relation_values_sql := '{}';
        FOR field IN SELECT * FROM a_type_field_map WHERE owner_id = in_type_id ORDER BY attnum LOOP
            relation_values_sql := relation_values_sql || a_conf_json_value_sql(
                'field', field.field_type_id, field.field_typ, candidate_json -> field.field_id);
        END LOOP;
        EXECUTE format('SELECT ARRAY[ROW(%s)::%s]',array_to_string(relation_values_sql,','),register_type.class_oid::regclass)
            INTO proposed_rows;
    END IF;
    CALL a_lock_info_keys(in_type_id,previous_rows,proposed_rows,false,NULL,in_operation<>'delete');
    -- The first RLS read built the typed partial candidate. It may have
    -- waited on the group, master or row. Refuse a stale source before
    -- dispatch, and still repeat the token in the final RLS statement.
    SELECT executed.row_count,executed.rows INTO row_count,actual_rows
        FROM a_execute_rls_info_register_statement(statement,current_schema()) executed;
    IF in_operation='create' AND row_count<>0 THEN
        RAISE EXCEPTION 'Register record key is already in use';
    ELSIF in_operation<>'create' AND (row_count<>1 OR (actual_rows->0)::text IS DISTINCT FROM (in_expected #>> '{}')) THEN
        RAISE EXCEPTION 'Register record was changed by another session. Reload or cancel.';
    END IF;
    original_keys := jsonb_build_array(in_key);

    <<editor_write>>
    BEGIN
        CALL a_exchange_begin_scope(ctx,in_type_id,false);
        CALL a_exchange_guard_group(in_type_id,proposed_rows);
        failure_stage := 'BeforeWrite';
        before_ctx.operation := in_operation;
        before_ctx.type_id := in_type_id;
        before_ctx.write_state := '{}'::jsonb;
        before_ctx.recorder := NULL;
        before_ctx.params := NULL;
        before_ctx.load_mode := false;
        before_ctx.original_keys := original_keys;
        CALL a_register_before_handlers(ctx,result,before_ctx,register_type.before_write,previous_rows,proposed_rows,in_operation='delete');
        IF result.failed THEN RAISE EXCEPTION 'Register lifecycle rejected the operation'; END IF;

        failure_stage := 'candidate validation';
        IF in_operation <> 'delete' THEN
            IF register_type.register_periodicity IS NOT NULL AND cardinality(register_type.before_write) > 0 THEN
                EXECUTE format('SELECT ARRAY(SELECT jsonb_populate_record(r,jsonb_build_object(''period$'',date_trunc(%L,r."period$")))
                    FROM unnest($1) r)',register_type.register_periodicity) INTO proposed_rows USING proposed_rows;
            END IF;
            relation_count:=cardinality(proposed_rows);
            IF relation_count <> 1 THEN RAISE EXCEPTION 'BeforeWrite must leave exactly one register candidate'; END IF;
            EXECUTE format('SELECT %s FROM unnest($1) target',output_expr) INTO STRICT candidate_json USING proposed_rows;
            FOR field IN SELECT * FROM a_type_field_map WHERE owner_id = in_type_id ORDER BY attnum LOOP
                IF (field.field_typ = 'd' OR field.field_id = '-13') AND candidate_json -> field.field_id = 'null'::jsonb THEN
                    RAISE EXCEPTION 'Register dimension cannot be null';
                END IF;
                IF field.deny_incomplete_values THEN
                    dimension_checks := dimension_checks || a_register_dimension_clause(
                        field.field_type_typ,field.field_type_id,field.field_name);
                END IF;
                insert_values_sql := insert_values_sql || a_conf_json_value_sql(
                    'field', field.field_type_id, field.field_typ, candidate_json -> field.field_id);
                IF field.field_typ = 'd' OR field.field_id = '-13' THEN
                    final_keys := coalesce(final_keys, '{}'::jsonb) || jsonb_build_object(field.field_id, candidate_json -> field.field_id);
                END IF;
                -- Both the period and dimensions may move in the same CAS update.
                update_sql := update_sql || format('%I = %s', field.field_name, insert_values_sql[array_upper(insert_values_sql,1)]);
            END LOOP;
            IF dimension_checks <> '' THEN
                EXECUTE format('SELECT missing FROM (SELECT CASE %s END AS missing FROM unnest($1) AS source) checked '
                    'WHERE missing IS NOT NULL LIMIT 1',dimension_checks)
                    INTO empty_dimension USING proposed_rows;
                IF empty_dimension IS NOT NULL THEN
                    RAISE EXCEPTION 'Register %.% cannot be empty', register_type.type_name,empty_dimension USING ERRCODE='23514';
                END IF;
            END IF;
            CALL a_validate_characteristic_assignments(in_type_id, ctx.site, proposed_rows);
        ELSE
            final_keys := '[]'::jsonb;
        END IF;

        IF cardinality(register_type.before_write)>0 THEN
            CALL a_lock_info_keys(in_type_id,previous_rows,proposed_rows,false,NULL,in_operation<>'delete');
        END IF;
        IF in_operation <> 'delete' THEN
            CALL a_touch_independent_master_guards(in_type_id, proposed_rows);
        END IF;
        CALL a_exchange_guard_group(in_type_id,proposed_rows);
        failure_stage := 'RLS DML';
        IF in_operation = 'create' THEN
            statement := format('WITH changed AS (
                INSERT INTO %I.%I (%s) VALUES (%s) RETURNING *
            ) SELECT count(*)::integer, coalesce(jsonb_agg(%s), ''[]''::jsonb) FROM changed target',
                current_schema(), register_type.type_name, array_to_string(columns_sql, ', '),
                array_to_string(insert_values_sql, ', '), output_expr);
        ELSIF in_operation = 'update' THEN
            statement := format('WITH changed AS (
                UPDATE %I.%I AS target SET %s WHERE %s AND %s RETURNING target.*
            ) SELECT count(*)::integer, coalesce(jsonb_agg(%s), ''[]''::jsonb) FROM changed target',
                current_schema(), register_type.type_name, array_to_string(update_sql, ', '),
                array_to_string(key_matches_sql, ' AND '), array_to_string(expected_matches_sql, ' AND '), output_expr);
        ELSE
            statement := format('WITH changed AS (
                DELETE FROM %I.%I AS target WHERE %s AND %s RETURNING target.*
            ) SELECT count(*)::integer, coalesce(jsonb_agg(%s), ''[]''::jsonb) FROM changed target',
                current_schema(), register_type.type_name, array_to_string(key_matches_sql, ' AND '),
                array_to_string(expected_matches_sql, ' AND '), output_expr);
        END IF;
        SELECT executed.row_count, executed.rows INTO row_count, stored_json
          FROM a_execute_rls_info_register_statement(statement, current_schema()) executed;
        IF row_count <> 1 THEN
            CALL a_log_error(result.msg, result.failed, 'Register write is not allowed or the source record is stale');
            RAISE EXCEPTION 'Register write was rejected';
        END IF;
        relation_values_sql := '{}';
        FOR field IN SELECT * FROM a_type_field_map WHERE owner_id = in_type_id ORDER BY attnum LOOP
            relation_values_sql := relation_values_sql || a_conf_json_value_sql(
                'field', field.field_type_id, field.field_typ, stored_json -> 0 -> field.field_id);
        END LOOP;
        EXECUTE format('SELECT ARRAY[ROW(%s)::%s]',array_to_string(relation_values_sql,','),register_type.class_oid::regclass)
            INTO persisted_rows;

        PERFORM a_tx_mark(a_info_resources(in_type_id,previous_rows,persisted_rows));
        IF register_type.register_periodicity IS NOT NULL THEN
            CALL a_refresh_independent_register_slices(in_type_id, previous_rows, persisted_rows);
        END IF;
        failure_stage := 'OnWrite';
        on_ctx.operation := in_operation;
        on_ctx.type_id := in_type_id;
        on_ctx.write_state := before_ctx.write_state;
        on_ctx.recorder := NULL;
        on_ctx.params := NULL;
        on_ctx.load_mode := false;
        on_ctx.original_keys := original_keys;
        on_ctx.final_keys := CASE WHEN in_operation = 'delete' THEN '[]'::jsonb ELSE jsonb_build_array(final_keys) END;
        CALL a_register_after_handlers(ctx,result,on_ctx,register_type.on_write,previous_rows,persisted_rows,memory_rows);
        IF result.failed THEN RAISE EXCEPTION 'Register lifecycle rejected the operation'; END IF;
        IF EXISTS (SELECT FROM a_exchange_plan_content WHERE target_type_id=in_type_id) THEN
            CALL a_exchange_groups_changed(in_type_id,to_jsonb(previous_rows),
                CASE WHEN in_operation='delete' THEN '[]'::jsonb ELSE to_jsonb(persisted_rows) END);
        END IF;
        CALL a_exchange_end_scope(in_type_id);
        out_data := CASE WHEN in_operation = 'delete'
            THEN jsonb_build_object('rows', '[]'::jsonb, 'expected', NULL, 'key', NULL)
            ELSE jsonb_build_object('rows', stored_json, 'expected', (stored_json -> 0)::text,
                'key', a_info_register_editor_key(in_type_id, stored_json -> 0)) END;
    EXCEPTION
        WHEN serialization_failure OR deadlock_detected THEN RAISE;
        WHEN unique_violation THEN
            CALL a_log_error(result.msg, result.failed, 'Register record key is already in use');
        WHEN insufficient_privilege THEN
            CALL a_log_error(result.msg, result.failed, 'Register write is not allowed');
        WHEN check_violation OR not_null_violation OR invalid_text_representation OR numeric_value_out_of_range THEN
            -- Only reveal a published field name from our own dimension check.
            -- Constraint text from storage or user handlers remains private.
            CALL a_log_error(result.msg, result.failed, CASE WHEN empty_dimension IS NOT NULL THEN
                format('Register %s.%s cannot be empty',register_type.type_name,empty_dimension)
                ELSE 'Register candidate violates its field contract' END);
        WHEN others THEN
            CALL a_log_debug(result.msg, ctx.is_debug,
                'Register editor failure at ' || failure_stage || ' (SQLSTATE ' || SQLSTATE || ')');
            IF NOT result.failed THEN
                CALL a_log_error(result.msg, result.failed, CASE WHEN ctx.is_debug
                    THEN 'Register operation failed at ' || failure_stage || ' (SQLSTATE ' || SQLSTATE || ')'
                    ELSE 'Register operation failed' END);
            END IF;
    END editor_write;

    PERFORM set_config('r1.independent_register_write_stack', guard_stack, true);
EXCEPTION WHEN serialization_failure OR deadlock_detected THEN RAISE;
WHEN others THEN
    out_data := jsonb_build_object('rows', '[]'::jsonb, 'expected', NULL, 'key', NULL);
    CALL a_log_debug(result.msg, ctx.is_debug,
        'Register editor failure at ' || failure_stage || ' (SQLSTATE ' || SQLSTATE || ')');
    IF NOT result.failed THEN
        CALL a_log_error(result.msg, result.failed, CASE WHEN ctx.is_debug
            THEN 'Register operation failed at ' || failure_stage || ' (SQLSTATE ' || SQLSTATE || ')'
            ELSE 'Register operation failed' END);
    END IF;
END;
$$ LANGUAGE plpgsql;
REVOKE ALL ON PROCEDURE a_typed_info_register_editor(anyarray,a_ctx,a_result,text,text,jsonb,jsonb,jsonb,jsonb) FROM PUBLIC,r1_runtime;

DROP PROCEDURE IF EXISTS a_call_save_info_register CASCADE;
CREATE PROCEDURE a_call_save_info_register(IN ctx a_ctx, INOUT result a_result, INOUT data anyarray,
    IN in_params jsonb DEFAULT NULL, IN in_load_mode boolean DEFAULT false) AS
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
    CALL a_exchange_barrier();
    SELECT tm.* INTO register_type FROM pg_type array_type
    JOIN pg_type element_type ON element_type.oid = array_type.typelem
    JOIN a_type_map tm ON tm.class_oid = element_type.typrelid
    WHERE array_type.oid = pg_typeof(data)::oid AND left(tm.id, 1) = '1'
      AND tm.typ = 'md_independent_info_register' AND tm.t_typ = 't';
    IF NOT FOUND THEN RAISE EXCEPTION 'Typed register write expects an array of a published independent register composite'; END IF;
    IF data IS NULL OR coalesce(array_ndims(data), 1) <> 1 THEN RAISE EXCEPTION 'Register record set must be a one-dimensional non-null array'; END IF;
    output_expr := a_conf_full_json_expr(register_type.id, 'r', false);
    EXECUTE format('SELECT coalesce(jsonb_agg(%s ORDER BY ordinality), ''[]''::jsonb) FROM unnest($1) WITH ORDINALITY AS r', output_expr)
        INTO input_json USING data;
    CALL a_call_json_info_register(ctx, result, register_type.id, 'write', input_json, '{}'::jsonb, output_json, in_params, in_load_mode);
    IF result.failed THEN RETURN; END IF;
    FOR row_json IN SELECT value FROM jsonb_array_elements(output_json) LOOP
        fields_sql := '{}';
        FOR field IN SELECT * FROM a_type_field_map WHERE owner_id = register_type.id ORDER BY attnum LOOP
            fields_sql := fields_sql || a_conf_json_value_sql('field', field.field_type_id, field.field_typ, row_json -> field.field_id);
        END LOOP;
        rows_sql := rows_sql || format('ROW(%s)::%I.%I', array_to_string(fields_sql, ', '), current_schema(), register_type.type_name);
    END LOOP;
    EXECUTE format('SELECT ARRAY[%s]::%I.%I[]', array_to_string(rows_sql, ', '), current_schema(), register_type.type_name) INTO data;
END;
$$ LANGUAGE plpgsql;
REVOKE ALL ON PROCEDURE a_call_json_info_register(a_ctx,a_result,text,text,jsonb,jsonb,jsonb,jsonb,boolean),
    a_call_save_info_register(a_ctx,a_result,anyarray,jsonb,boolean) FROM PUBLIC, r1_runtime;
