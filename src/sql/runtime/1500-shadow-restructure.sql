/*
 * PG-SHADOW-01.
 *
 * These helpers compile a bounded, typed old -> target copy from tmp_types, the
 * transaction-local descriptor graph built by a_call_conf.  They deliberately
 * do not inspect or mutate configuration-independent bootstrap storage.
 */

-- Accept the same wire spelling as sys_uuid.adjust_value$. PostgreSQL also
-- accepts compact and braced spellings, which the metadata contract excludes.
CREATE OR REPLACE FUNCTION a_scalar_uuid(in_value text) RETURNS uuid
LANGUAGE plpgsql IMMUTABLE STRICT PARALLEL SAFE AS $$
DECLARE
    parsed uuid;
BEGIN
    IF in_value = '' THEN RETURN '00000000-0000-0000-0000-000000000000'::uuid; END IF;
    parsed := in_value::uuid;
    IF lower(in_value) <> parsed::text THEN
        RAISE EXCEPTION 'Expected a UUID in 8-4-4-4-12 format' USING ERRCODE = '22P02';
    END IF;
    RETURN parsed;
END;
$$;

CREATE FUNCTION a_conf_shadow_assert_text(in_value text, in_max_length integer, in_path text)
RETURNS text
LANGUAGE plpgsql IMMUTABLE PARALLEL SAFE AS
$$
BEGIN
    IF in_value IS NOT NULL AND in_max_length IS NOT NULL
       AND char_length(in_value) > in_max_length THEN
        RAISE EXCEPTION 'STRING_LENGTH_OVERFLOW at %: length %, target %',
            in_path, char_length(in_value), in_max_length;
    END IF;
    RETURN in_value;
END;
$$;

CREATE FUNCTION a_conf_shadow_temporal_mode(in_checks text[])
RETURNS text
LANGUAGE plpgsql IMMUTABLE PARALLEL SAFE AS
$$
DECLARE
    checks_text text := lower(array_to_string(coalesce(in_checks, '{}'::text[]), ' '));
BEGIN
    IF checks_text LIKE '%value::date%0001-01-01%' THEN RETURN 'time'; END IF;
    IF checks_text LIKE '%date_trunc(''quarter''%' THEN RETURN 'quarter'; END IF;
    IF checks_text LIKE '%date_trunc(''month''%' THEN RETURN 'month'; END IF;
    IF checks_text LIKE '%date_trunc(''year''%' THEN RETURN 'year'; END IF;
    IF checks_text LIKE '%date_trunc(''day''%' THEN RETURN 'date'; END IF;
    RETURN 'timestamp';
END;
$$;

CREATE FUNCTION a_conf_shadow_target_type_sql(in_type_id text, in_is_array boolean DEFAULT false)
RETURNS text
LANGUAGE plpgsql STABLE AS
$$
DECLARE
    target_name text;
    target_affected boolean;
    shared boolean;
BEGIN
    SELECT new_name, affected, new_typ::text = 'md_shared_scalar'
      INTO target_name, target_affected, shared
      FROM pg_temp.tmp_types
     WHERE id = in_type_id AND new_name IS NOT NULL;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'TARGET_TYPE_NOT_FOUND: %', in_type_id;
    END IF;
    IF target_affected THEN target_name := upper(target_name); END IF;
    RETURN CASE WHEN shared THEN 'app.' ELSE '' END || format('%I%s', target_name, CASE WHEN in_is_array THEN '[]' ELSE '' END);
END;
$$;

CREATE FUNCTION a_conf_shadow_default_expr(
    in_type_id text,
    in_is_array boolean,
    in_path text,
    in_stack text[] DEFAULT '{}'::text[]
)
RETURNS text
LANGUAGE plpgsql STABLE AS
$$
DECLARE
    target record;
    attribute record;
    expressions text[] := '{}'::text[];
    type_sql text;
    raw_type_id text;
    raw_expr text;
BEGIN
    type_sql := a_conf_shadow_target_type_sql(in_type_id, in_is_array);
    IF in_is_array THEN RETURN format('ARRAY[]::%s', type_sql); END IF;

    SELECT * INTO target FROM pg_temp.tmp_types
     WHERE id = in_type_id AND new_name IS NOT NULL;
    IF NOT FOUND THEN RAISE EXCEPTION 'TARGET_TYPE_NOT_FOUND at %: %', in_path, in_type_id; END IF;

    IF target.t_typ = 'f' THEN
        RETURN format('%L::uuid::%s',
            '00000000-0000-0000-0000-00000000' || right(target.id, 4), type_sql);
    ELSIF target.t_typ = 'u' OR target.t_typ = 's' THEN
        RETURN format('NULL::%s', type_sql);
    ELSIF target.t_typ = 'd' THEN
        CASE target.new_typ::text
            WHEN 'md_boolean' THEN RETURN format('false::%s', type_sql);
            WHEN 'md_number' THEN RETURN format('0::%s', type_sql);
            WHEN 'md_string' THEN RETURN format('%L::%s',
                CASE WHEN target.new_checks[1] = 'uuid' THEN '00000000-0000-0000-0000-000000000000' ELSE '' END, type_sql);
            WHEN 'md_temporal' THEN RETURN format('timestamp %L::%s', '0001-01-01 00:00:00', type_sql);
            WHEN 'md_blob' THEN RETURN format('0::%s', type_sql);
            WHEN 'md_shared_scalar' THEN
                RETURN (SELECT format('%L::%s', s.empty_value, type_sql) FROM a_solution_scalar s WHERE s.type_id = in_type_id);
            ELSE
                RAISE EXCEPTION 'DEFAULT_UNSUPPORTED at %: %/%', in_path, target.new_typ, target.id;
        END CASE;
    ELSIF target.t_typ IN ('c', 'r') THEN
        IF in_type_id = ANY(in_stack) THEN
            RAISE EXCEPTION 'UNSUPPORTED_TYPE_CYCLE at %: %', in_path, in_stack || in_type_id;
        END IF;
        FOR attribute IN SELECT a.* FROM unnest(target.attributes) WITH ORDINALITY a ORDER BY a.ordinality LOOP
            IF attribute.new_name IS NULL THEN CONTINUE; END IF;
            IF target.new_typ::text = 'md_scalar_ref_union' THEN
                expressions := array_append(expressions, 'NULL');
            ELSIF attribute.new_name = 'parent_id$' THEN
                expressions := array_append(expressions, 'NULL');
            ELSE
                expressions := expressions || a_conf_shadow_default_expr(
                    attribute.new_type, attribute.typ = 't', in_path || '.' || attribute.new_name,
                    in_stack || in_type_id);
            END IF;
        END LOOP;
        RETURN format('ROW(%s)::%s', array_to_string(expressions, ', '), type_sql);
    ELSIF target.t_typ = 't' THEN
        RETURN format('NULL::%s', type_sql);
    END IF;
    RAISE EXCEPTION 'DEFAULT_UNSUPPORTED at %: storage %', in_path, target.t_typ;
END;
$$;

CREATE FUNCTION a_conf_shadow_convert_expr(
    in_expression text,
    in_old_type_id text,
    in_new_type_id text,
    in_is_array boolean,
    in_path text,
    in_stack text[] DEFAULT '{}'::text[]
)
RETURNS text
LANGUAGE plpgsql STABLE AS
$$
DECLARE
    old_type record;
    target record;
    target_attribute record;
    old_attribute record;
    target_sql text;
    target_base text;
    source_mode text;
    target_mode text;
    scalar_expression text;
    item_expression text;
    item_alias text;
    expressions text[] := '{}'::text[];
    max_length integer;
    raw_old_type_id text;
    raw_new_type_id text;
    raw_expression text;
BEGIN
    SELECT * INTO old_type FROM pg_temp.tmp_types
     WHERE id = in_old_type_id AND old_name IS NOT NULL;
    SELECT * INTO target FROM pg_temp.tmp_types
     WHERE id = in_new_type_id AND new_name IS NOT NULL;
    IF old_type.id IS NULL OR target.id IS NULL THEN
        RAISE EXCEPTION 'CONVERSION_TYPE_NOT_FOUND at %: % -> %', in_path, in_old_type_id, in_new_type_id;
    END IF;
    target_sql := a_conf_shadow_target_type_sql(in_new_type_id, in_is_array);

    IF in_is_array THEN
        -- Nested collection fields increase the composite stack depth.
        item_alias := 'shadow_item_' || cardinality(in_stack)::text;
        item_expression := a_conf_shadow_convert_expr(
            format('(%s)[%I.ordinality]', in_expression, item_alias),
            in_old_type_id, in_new_type_id, false, in_path || '[]', in_stack);
        RETURN format(
            'CASE WHEN (%1$s)::text IS NULL THEN NULL::%2$s ELSE (' ||
            'SELECT coalesce(array_agg(%3$s ORDER BY %4$I.ordinality), ARRAY[]::%2$s) ' ||
            'FROM generate_subscripts(%1$s, 1) AS %4$I(ordinality))::%2$s END',
            in_expression, target_sql, item_expression, item_alias);
    END IF;

    IF target.t_typ = 's' THEN
        raw_old_type_id := '2' || right(old_type.id, 4);
        raw_new_type_id := '2' || right(target.id, 4);
        raw_expression := a_conf_shadow_convert_expr(
            in_expression, raw_old_type_id, raw_new_type_id, false, in_path, in_stack);
        RETURN format('CASE WHEN (%s)::text IS NULL THEN NULL::%s ELSE (%s)::%s END',
            in_expression, target_sql, raw_expression, target_sql);
    END IF;

    IF target.t_typ IN ('c', 'r') THEN
        IF in_new_type_id = ANY(in_stack) THEN
            RAISE EXCEPTION 'UNSUPPORTED_TYPE_CYCLE at %: %', in_path, in_stack || in_new_type_id;
        END IF;
        FOR target_attribute IN
            SELECT a.* FROM unnest(target.attributes) WITH ORDINALITY a
             WHERE a.new_name IS NOT NULL ORDER BY a.ordinality
        LOOP
            SELECT a.* INTO old_attribute
              FROM unnest(old_type.attributes) WITH ORDINALITY a
             WHERE a.old_name IS NOT NULL AND a.id = target_attribute.id AND a.typ = target_attribute.typ;
            IF NOT FOUND THEN
                IF target.new_typ::text = 'md_scalar_ref_union' OR target_attribute.new_name = 'parent_id$' THEN
                    expressions := array_append(expressions, 'NULL');
                ELSE
                    expressions := expressions || a_conf_shadow_default_expr(
                        target_attribute.new_type, target_attribute.typ = 't',
                        in_path || '.' || target_attribute.new_name, in_stack || in_new_type_id);
                END IF;
            ELSE
                expressions := expressions || a_conf_shadow_convert_expr(
                    format('(%s).%I', in_expression, old_attribute.old_name),
                    old_attribute.old_type, target_attribute.new_type,
                    target_attribute.typ = 't', in_path || '.' || target_attribute.new_name,
                    in_stack || in_new_type_id);
            END IF;
        END LOOP;
        RETURN format(
            'CASE WHEN (%1$s)::text IS NULL THEN NULL::%2$s ELSE ROW(%3$s)::%2$s END',
            in_expression, target_sql, array_to_string(expressions, ', '));
    END IF;

    IF old_type.t_typ IN ('c', 'r', 's') OR target.t_typ IN ('c', 'r', 's') THEN
        RAISE EXCEPTION 'UNSUPPORTED_CONVERSION at %: %/% -> %/%',
            in_path, old_type.old_typ, old_type.id, target.new_typ, target.id;
    END IF;

    IF in_old_type_id = in_new_type_id AND NOT target.affected THEN RETURN in_expression; END IF;
    target_base := target.new_checks[1];

    IF target.new_typ::text = 'md_string' THEN
        IF target_base = 'uuid' THEN
            IF old_type.old_typ::text <> 'md_string' THEN
                RAISE EXCEPTION 'UNSUPPORTED_CONVERSION at %: % -> sys_uuid', in_path, old_type.old_typ;
            END IF;
            IF old_type.old_checks[1] = 'uuid' THEN RETURN format('(%s)::uuid::%s', in_expression, target_sql); END IF;
            RETURN format('a_scalar_uuid((%s)::text)::%s', in_expression, target_sql);
        END IF;
        max_length := coalesce(
            nullif(substring(target_base FROM '^varchar\(([0-9]+)\)$'), ''),
            nullif(substring(target_base FROM '^character varying\(([0-9]+)\)$'), '')
        )::integer;
        IF old_type.old_typ::text = 'md_string' AND old_type.old_checks[1] = 'uuid' AND max_length < 36 THEN
            RAISE EXCEPTION 'STRING_LENGTH_OVERFLOW at %: length 36, target %', in_path, max_length;
        END IF;
        IF old_type.old_typ::text = 'md_number' THEN
            scalar_expression := format('(%s)::numeric::text', in_expression);
        ELSIF old_type.old_typ::text = 'md_temporal' THEN
            source_mode := a_conf_shadow_temporal_mode(old_type.old_checks);
            scalar_expression := CASE source_mode
                WHEN 'date' THEN format('to_char((%s)::timestamp, %L)', in_expression, 'YYYY-MM-DD')
                WHEN 'time' THEN format('to_char((%s)::timestamp, %L)', in_expression, 'HH24:MI:SS')
                WHEN 'month' THEN format('to_char((%s)::timestamp, %L)', in_expression, 'YYYY-MM')
                WHEN 'quarter' THEN format(
                    'to_char((%s)::timestamp, %L) || %L || extract(quarter from (%s)::timestamp)::integer::text',
                    in_expression, 'YYYY-', 'Q', in_expression)
                WHEN 'year' THEN format('to_char((%s)::timestamp, %L)', in_expression, 'YYYY')
                ELSE format('to_char((%s)::timestamp, %L)', in_expression, 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
            END;
        ELSIF old_type.old_typ::text = 'md_string' THEN
            scalar_expression := format('(%s)::text', in_expression);
        ELSE
            RAISE EXCEPTION 'UNSUPPORTED_CONVERSION at %: % -> md_string', in_path, old_type.old_typ;
        END IF;
        RETURN format('a_conf_shadow_assert_text(%s, %s, %L)::%s', scalar_expression,
            coalesce(max_length::text, 'NULL'), in_path, target_sql);
    END IF;

    IF old_type.old_typ::text = 'md_temporal' AND target.new_typ::text = 'md_temporal' THEN
        target_mode := a_conf_shadow_temporal_mode(target.new_checks);
        scalar_expression := CASE target_mode
            WHEN 'date' THEN format('date_trunc(''day'', (%s)::timestamp)', in_expression)
            WHEN 'month' THEN format('date_trunc(''month'', (%s)::timestamp)', in_expression)
            WHEN 'quarter' THEN format('date_trunc(''quarter'', (%s)::timestamp)', in_expression)
            WHEN 'year' THEN format('date_trunc(''year'', (%s)::timestamp)', in_expression)
            WHEN 'time' THEN format(
                '(date %L + ((%s)::timestamp - date_trunc(''day'', (%s)::timestamp)))::timestamp(3)',
                '0001-01-01', in_expression, in_expression)
            ELSE format('(%s)::timestamp(3)', in_expression)
        END;
        RETURN format('(%s)::%s', scalar_expression, target_sql);
    END IF;

    IF old_type.old_typ::text = target.new_typ::text THEN
        IF target.t_typ IN ('f', 'u') THEN
            RETURN format('(%s)::uuid::%s', in_expression, target_sql);
        ELSIF target.new_typ::text = 'md_number' THEN
            RETURN format('(%s)::numeric::%s', in_expression, target_sql);
        ELSIF target.new_typ::text = 'md_boolean' THEN
            RETURN format('(%s)::boolean::%s', in_expression, target_sql);
        ELSIF target.new_typ::text = 'md_blob' THEN
            RETURN format('(%s)::integer::%s', in_expression, target_sql);
        ELSIF target.new_typ::text = 'md_shared_scalar' AND old_type.id = target.id THEN
            RETURN format('(%s)::%s', in_expression, target_sql);
        END IF;
    END IF;

    IF old_type.t_typ IN ('f', 'u') AND target.t_typ IN ('f', 'u') THEN
        RETURN format('(%s)::uuid::%s', in_expression, target_sql);
    END IF;
    RAISE EXCEPTION 'UNSUPPORTED_CONVERSION at %: %/% -> %/%',
        in_path, old_type.old_typ, old_type.id, target.new_typ, target.id;
END;
$$;

CREATE PROCEDURE a_conf_restructure_shadow(
    IN ctx a_ctx,
    INOUT result a_result,
    IN in_json jsonb
)
LANGUAGE plpgsql AS
$$
DECLARE
    item record;
    item2 record;
    sql_cmd text;
    presentation_signatures text;
    dropped_view boolean;
    blocked_view text;
    type_sql text;
    columns_sql text[];
    values_sql text[];
    group_expr text;
    value_expr text;
    primary_key_fields text[];
    source_count bigint;
    target_count bigint;
    logical_collision boolean;
    changed_count integer;
    pending_count integer;
    progress_count integer;
    fault_stage text := nullif(current_setting('r1.restructure_fault', true), '');
BEGIN
    -- PgRuntimeInstaller has already replaced executable routines, but it leaves every
    -- table/type/comment and all application data intact.  Capture those authoritative
    -- old descriptors and protected heap identities before the first restructuring DDL.
    CREATE TEMPORARY TABLE tmp_conf_restructure_snapshot ON COMMIT DROP AS
    WITH protected_names(object_name) AS (
        VALUES ('a_auth_user'), ('a_auth_session'), ('a_edit_lock'), ('a_event_log'), ('a_event_log_delivery'),
               ('a_event_log_checkpoint'), ('a_runtime_publication'),
               ('a_runtime_site_publication'), ('a_blob'), ('a_object_creation_receipt'),
               ('a_hook_operation'), ('a_hook')
    ), protected_objects AS (
        SELECT c.oid AS object_oid, c.relname::text AS object_name,
               c.relkind::text AS object_type, c.relfilenode, c.relowner,
               c.relrowsecurity, c.relforcerowsecurity,
               coalesce((
                   SELECT jsonb_agg(jsonb_build_array(a.attnum, a.attname,
                       a.atttypid, a.atttypmod) ORDER BY a.attnum)
                   FROM pg_attribute a
                   WHERE a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
               ), '[]'::jsonb) AS attributes
          FROM protected_names p
          JOIN pg_class c ON c.relname = p.object_name
          JOIN pg_namespace n ON n.oid = c.relnamespace
         WHERE n.nspname = current_schema()
    )
    SELECT current_schema()::text AS schema_name,
           coalesce((SELECT pg_version FROM a_runtime_publication WHERE singleton), 0) AS publication_revision,
           md5(coalesce((SELECT jsonb_agg(jsonb_build_object(
                   'id', t.id, 'storage', t.t_typ, 'name', t.old_name,
                   'checks', t.old_checks, 'attributes', t.attributes) ORDER BY t.id)::text
               FROM pg_temp.tmp_types t WHERE t.old_name IS NOT NULL), '[]')) AS managed_fingerprint,
           md5(coalesce((SELECT jsonb_agg(to_jsonb(p) ORDER BY p.object_name)::text
               FROM protected_objects p), '[]')) AS protected_fingerprint,
           coalesce((SELECT jsonb_agg(to_jsonb(p) ORDER BY p.object_name)
               FROM protected_objects p), '[]'::jsonb) AS protected_objects,
           clock_timestamp() AS captured_at;

    ALTER TABLE pg_temp.tmp_types
        ADD COLUMN structural_changed boolean NOT NULL DEFAULT false,
        ADD COLUMN affected boolean NOT NULL DEFAULT false,
        ADD COLUMN shadow_name text;

    IF EXISTS (SELECT 1 FROM pg_temp.tmp_types GROUP BY id HAVING count(*) > 1) THEN
        RAISE EXCEPTION 'IDENTITY_CONFLICT: a physical type id occurs more than once';
    END IF;

    UPDATE pg_temp.tmp_types t
       SET structural_changed = t.old_name IS NULL OR t.new_name IS NULL OR
           t.old_typ IS DISTINCT FROM t.new_typ OR
           (t.t_typ <> 's' AND t.old_checks IS DISTINCT FROM t.new_checks) OR
           t.old_register_periodicity IS DISTINCT FROM t.new_register_periodicity OR
           EXISTS (
               SELECT 1 FROM unnest(t.attributes) a
                WHERE a.old_name IS NULL OR a.new_name IS NULL OR
                      a.old_type IS DISTINCT FROM a.new_type OR a.old_name IS DISTINCT FROM a.new_name
           );
    -- A pure physical rename is handled without copying.  Attribute names are stable-ID renames too.
    UPDATE pg_temp.tmp_types t
       SET structural_changed = false
     WHERE t.old_name IS NOT NULL AND t.new_name IS NOT NULL
       AND t.old_typ IS NOT DISTINCT FROM t.new_typ
       AND t.old_register_periodicity IS NOT DISTINCT FROM t.new_register_periodicity
       AND (t.t_typ = 's' OR t.old_checks IS NOT DISTINCT FROM t.new_checks)
       AND NOT EXISTS (
           SELECT 1 FROM unnest(t.attributes) a
            WHERE a.old_name IS NULL OR a.new_name IS NULL OR a.old_type IS DISTINCT FROM a.new_type
       );
    UPDATE pg_temp.tmp_types SET affected = structural_changed AND new_name IS NOT NULL;
    LOOP
        UPDATE pg_temp.tmp_types single_field
           SET affected = true
          FROM pg_temp.tmp_types raw_type
         WHERE single_field.t_typ = 's' AND single_field.new_name IS NOT NULL
           AND NOT single_field.affected
           AND raw_type.id = '2' || right(single_field.id, 4)
           AND raw_type.affected;
        GET DIAGNOSTICS pending_count = ROW_COUNT;
        UPDATE pg_temp.tmp_types owner
           SET affected = true
         WHERE owner.new_name IS NOT NULL AND NOT owner.affected
           AND EXISTS (
               SELECT 1 FROM unnest(owner.attributes) attribute
               JOIN pg_temp.tmp_types dependency ON dependency.id = attribute.new_type
               WHERE attribute.new_name IS NOT NULL AND dependency.affected
           );
        GET DIAGNOSTICS changed_count = ROW_COUNT;
        EXIT WHEN pending_count + changed_count = 0;
    END LOOP;
    UPDATE pg_temp.tmp_types SET shadow_name = upper(new_name) WHERE affected;
    CALL a_exchange_detach_storage();

    CREATE TEMPORARY TABLE tmp_conf_restructure_plan (
        ordinal bigserial,
        action text NOT NULL,
        type_id text,
        old_name text,
        shadow_name text,
        final_name text,
        detail jsonb NOT NULL DEFAULT '{}'::jsonb
    ) ON COMMIT DROP;
    INSERT INTO tmp_conf_restructure_plan(action, type_id, old_name, shadow_name, final_name, detail)
    SELECT CASE
               WHEN old_name IS NULL THEN 'CREATE_MANAGED_OBJECT'
               WHEN new_name IS NULL THEN 'DROP_MANAGED_OBJECT'
               WHEN affected THEN 'SHADOW_REBUILD'
               WHEN old_name IS DISTINCT FROM new_name THEN 'RENAME_MANAGED_OBJECT'
               ELSE 'UNCHANGED'
           END,
           id, old_name, shadow_name, new_name,
           jsonb_build_object('storage', t_typ, 'metadata_type', typ,
               'deleted_fields', coalesce((SELECT jsonb_agg(a.id ORDER BY a.id)
                    FROM unnest(attributes) a WHERE a.old_name IS NOT NULL AND a.new_name IS NULL), '[]'::jsonb),
               'new_fields', coalesce((SELECT jsonb_agg(a.id ORDER BY a.id)
                    FROM unnest(attributes) a WHERE a.old_name IS NULL AND a.new_name IS NOT NULL), '[]'::jsonb))
      FROM pg_temp.tmp_types
     ORDER BY id;

    CREATE TEMPORARY TABLE tmp_conf_shadow_register_rebuild (
        type_id text PRIMARY KEY
    ) ON COMMIT DROP;
    INSERT INTO tmp_conf_shadow_register_rebuild(type_id)
    SELECT DISTINCT candidate.type_id
      FROM (
          SELECT t.id AS type_id
            FROM pg_temp.tmp_types t
           WHERE t.affected AND t.new_name IS NOT NULL
             AND left(t.id, 1) = '1'
             AND (t.new_typ IN ('md_info_register', 'md_accumulation_register', 'md_turnover_register')
                  OR t.new_typ = 'md_independent_info_register' AND t.new_register_periodicity IS NOT NULL)
          UNION
          SELECT '1' || right(t.id, 4)
            FROM pg_temp.tmp_types t
           WHERE t.affected AND t.new_name IS NOT NULL AND left(t.id, 1) IN ('3', '4', '5', '6')
      ) candidate
      JOIN pg_temp.tmp_types main_type ON main_type.id = candidate.type_id
       AND main_type.new_name IS NOT NULL
       AND main_type.new_typ IN ('md_info_register', 'md_independent_info_register', 'md_accumulation_register', 'md_turnover_register');

    IF fault_stage IS NOT NULL AND fault_stage NOT IN
       ('after_shadow_types', 'during_copy', 'after_indexes', 'after_drop_old', 'after_rename') THEN
        RAISE EXCEPTION 'RESTRUCTURE_FAULT_STAGE_INVALID: %', fault_stage;
    END IF;

    IF EXISTS (
        SELECT 1
          FROM pg_temp.tmp_types t
          JOIN pg_class c ON c.relname = t.shadow_name
          JOIN pg_namespace n ON n.oid = c.relnamespace
         WHERE t.affected AND n.nspname = current_schema()
    ) OR EXISTS (
        SELECT 1
          FROM pg_temp.tmp_types t
          JOIN pg_type p ON p.typname = t.shadow_name
          JOIN pg_namespace n ON n.oid = p.typnamespace
         WHERE t.affected AND n.nspname = current_schema()
    ) THEN
        RAISE EXCEPTION 'SHADOW_NAME_COLLISION: quoted uppercase object already exists';
    END IF;

    CREATE TEMPORARY TABLE tmp_conf_shadow_table_state ON COMMIT DROP AS
    SELECT t.id, t.old_name, t.new_name, t.shadow_name, c.relowner, c.relrowsecurity,
           c.relforcerowsecurity, c.relacl
      FROM pg_temp.tmp_types t
      JOIN pg_class c ON c.oid = t.class_oid
     WHERE t.t_typ = 't' AND t.affected AND t.old_name IS NOT NULL;

    -- Configuration-owned indexes have no r1 marker.  Build a compatible copy on the
    -- shadow heap before cutover, keep the original name occupied until the old heap is
    -- dropped, then return that name to the copied index.  A target-incompatible key or
    -- predicate fails here, before any old managed object is removed.  r1-marked indexes
    -- remain owned by their later publication reconciler and are not copied here.
    CREATE TEMPORARY TABLE tmp_conf_shadow_index_state ON COMMIT DROP AS
    SELECT t.id AS type_id, table_class.relname::text AS old_table_name,
           t.new_name AS new_table_name, t.shadow_name AS shadow_table_name,
           index_class.oid AS index_oid, index_class.relname::text AS index_name,
           ('$r1_shadow_idx_' || left(md5(t.id || ':' || index_class.oid::text), 32))::text
               AS shadow_index_name,
           index_definition.indisunique, index_definition.indnullsnotdistinct,
           index_definition.indisvalid, index_definition.indisready,
           pg_get_indexdef(index_class.oid) AS index_definition,
           substring(pg_get_indexdef(index_class.oid)
               FROM nullif(position(' USING ' IN pg_get_indexdef(index_class.oid)), 0) + 1) AS definition_suffix,
           description.description AS index_comment
      FROM pg_temp.tmp_types t
      JOIN pg_class table_class ON table_class.oid = t.class_oid
      JOIN pg_index index_definition ON index_definition.indrelid = table_class.oid
      JOIN pg_class index_class ON index_class.oid = index_definition.indexrelid
      LEFT JOIN pg_description description
        ON description.objoid = index_class.oid AND description.classoid = 'pg_class'::regclass
       AND description.objsubid = 0
     WHERE t.t_typ = 't' AND t.affected AND t.old_name IS NOT NULL
       AND NOT index_definition.indisprimary
       AND coalesce(description.description, '') NOT LIKE 'r1:%'
       AND NOT EXISTS (
           SELECT 1 FROM pg_constraint constraint_definition
            WHERE constraint_definition.conindid = index_class.oid
       );

    SELECT old_table_name AS table_name, index_name INTO item
      FROM tmp_conf_shadow_index_state
     WHERE NOT indisvalid OR NOT indisready OR definition_suffix IS NULL
     ORDER BY old_table_name, index_name LIMIT 1;
    IF FOUND THEN
        RAISE EXCEPTION 'CONFIGURATION_INDEX_INVALID: %.%', item.table_name, item.index_name;
    END IF;
    SELECT index_name, shadow_index_name INTO item
      FROM tmp_conf_shadow_index_state copied_index
     WHERE EXISTS (
         SELECT 1 FROM pg_class collision
          WHERE collision.relnamespace = current_schema()::regnamespace
            AND collision.relname = copied_index.shadow_index_name
     )
     ORDER BY index_name LIMIT 1;
    IF FOUND THEN
        RAISE EXCEPTION 'SHADOW_INDEX_NAME_COLLISION: % -> %', item.index_name, item.shadow_index_name;
    END IF;

    SELECT table_class.relname AS table_name, constraint_definition.conname AS constraint_name
      INTO item
      FROM pg_temp.tmp_types t
      JOIN pg_class table_class ON table_class.oid = t.class_oid
      JOIN pg_constraint constraint_definition ON constraint_definition.conrelid = table_class.oid
     WHERE t.t_typ = 't' AND t.affected AND t.old_name IS NOT NULL
       AND constraint_definition.contype NOT IN ('p', 'n')
     ORDER BY table_class.relname, constraint_definition.conname LIMIT 1;
    IF FOUND THEN
        RAISE EXCEPTION 'UNMANAGED_CONSTRAINT_DEPENDENCY: %.%', item.table_name, item.constraint_name;
    END IF;

    -- Protect physical dependants outside the set of heaps this publication replaces or retires.
    WITH affected_type_oids AS (
        SELECT coalesce(t.type_oid, c.reltype) AS type_oid
          FROM pg_temp.tmp_types t LEFT JOIN pg_class c ON c.oid = t.class_oid
         WHERE t.affected AND t.old_name IS NOT NULL
    ), affected_storage_oids AS (
        SELECT type_oid FROM affected_type_oids WHERE type_oid IS NOT NULL
        UNION
        SELECT p.oid FROM pg_type p JOIN affected_type_oids a ON p.typelem = a.type_oid
    )
    SELECT relation.relname AS table_name, attribute.attname AS field_name,
           pg_catalog.format_type(attribute.atttypid, attribute.atttypmod) AS field_type
      INTO item
      FROM pg_attribute attribute
      JOIN affected_storage_oids affected ON affected.type_oid = attribute.atttypid
      JOIN pg_class relation ON relation.oid = attribute.attrelid
      JOIN pg_namespace namespace ON namespace.oid = relation.relnamespace
     WHERE attribute.attnum > 0 AND NOT attribute.attisdropped
       AND relation.relkind IN ('r', 'p')
       AND NOT EXISTS (SELECT 1 FROM pg_temp.tmp_types t WHERE (t.affected OR t.new_name IS NULL) AND t.class_oid = relation.oid)
     ORDER BY namespace.nspname, relation.relname, attribute.attnum LIMIT 1;
    IF FOUND THEN
        RAISE EXCEPTION 'PROTECTED_DEPENDENCY: changed type -> %.% (%)',
            item.table_name, item.field_name, item.field_type;
    END IF;

    FOR item IN
        SELECT old_name FROM pg_temp.tmp_types
         WHERE t_typ = 't' AND old_name IS NOT NULL AND (affected OR new_name IS NULL)
         ORDER BY old_name
    LOOP
        EXECUTE format('LOCK TABLE %I.%I IN ACCESS EXCLUSIVE MODE', current_schema(), item.old_name);
    END LOOP;

    -- Policies and generated query objects are rebuilt later in the same publication transaction.
    FOR item IN
        SELECT p.polname, c.relname FROM pg_policy p
        JOIN pg_class c ON c.oid = p.polrelid JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = current_schema()
          AND EXISTS (SELECT 1 FROM pg_temp.tmp_types t WHERE t.t_typ = 't' AND t.old_name = c.relname)
    LOOP
        EXECUTE format('DROP POLICY %I ON %I.%I', item.polname, current_schema(), item.relname);
    END LOOP;
    LOOP
        dropped_view := false;
        blocked_view := NULL;
        FOR item IN
            WITH managed AS (
                SELECT c.oid, c.relkind, c.relname, c.reltype, t.typarray
                  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
                  JOIN pg_type t ON t.oid = c.reltype
                 WHERE n.nspname = current_schema() AND c.relkind IN ('v', 'm')
                   AND NOT EXISTS (SELECT FROM pg_depend d WHERE d.classid = 'pg_class'::regclass
                       AND d.objid = c.oid AND d.refclassid = 'pg_extension'::regclass AND d.deptype = 'e')
            )
            SELECT v.relkind, v.relname FROM managed v
            -- Try leaves first. Dependencies can name a relation, its row type or the corresponding array.
            ORDER BY EXISTS (
                SELECT FROM pg_depend d JOIN pg_rewrite r ON d.classid = 'pg_rewrite'::regclass AND r.oid = d.objid
                JOIN managed child ON child.oid = r.ev_class
                WHERE child.oid <> v.oid AND (
                    (d.refclassid = 'pg_class'::regclass AND d.refobjid = v.oid) OR
                    (d.refclassid = 'pg_type'::regclass AND d.refobjid IN (v.reltype, v.typarray)))
            ), v.relname COLLATE "C"
        LOOP
            sql_cmd := format('DROP %s %I.%I RESTRICT',
                CASE WHEN item.relkind = 'm' THEN 'MATERIALIZED VIEW' ELSE 'VIEW' END,
                current_schema(), item.relname);
            BEGIN
                EXECUTE sql_cmd;
                dropped_view := true;
            EXCEPTION WHEN dependent_objects_still_exist THEN
                IF blocked_view IS NULL THEN blocked_view := sql_cmd; END IF;
            END;
        END LOOP;
        EXIT WHEN blocked_view IS NULL;
        -- At a fixed point the first blocked leaf surfaces its external dependency.
        -- An internal cycle with no leaf reports the first name in the same stable order.
        IF NOT dropped_view THEN EXECUTE blocked_view; END IF;
    END LOOP;
    -- Drop only published overloads bound to the old row/domain OIDs. RESTRICT
    -- still protects independent user functions and other external dependants.
    IF to_regclass(format('%I.a_type_map',current_schema())) IS NOT NULL THEN
        SELECT string_agg(fn::regprocedure::text, ', ' ORDER BY fn) INTO presentation_signatures
        FROM (
            SELECT m.presentation_function_oid AS fn FROM a_type_map m
            WHERE EXISTS (SELECT FROM pg_temp.tmp_types t WHERE t.old_name IN (m.type_name,'sys_string') AND (t.affected OR t.new_name IS NULL))
              AND m.presentation_function_oid=to_regprocedure(format('%I.presentation(%I.%I)',current_schema(),current_schema(),m.type_name))
            UNION
            SELECT to_regprocedure(format('%I.presentation(%I.a_event_log)',current_schema(),current_schema()))::oid
            WHERE EXISTS (SELECT FROM pg_temp.tmp_types WHERE old_name='sys_string' AND (affected OR new_name IS NULL))
              AND to_regclass(format('%I.a_event_log',current_schema())) IS NOT NULL
        ) generated;
        IF presentation_signatures IS NOT NULL THEN EXECUTE 'DROP FUNCTION ' || presentation_signatures || ' RESTRICT'; END IF;
    END IF;
    IF to_regclass(format('%I.a_generated_register_function_map', current_schema())) IS NOT NULL THEN
        FOR item IN SELECT DISTINCT function_oid FROM a_generated_register_function_map ORDER BY function_oid LOOP
            IF EXISTS (SELECT 1 FROM pg_proc WHERE oid = item.function_oid) THEN
                EXECUTE format('DROP FUNCTION %s', item.function_oid::regprocedure);
            END IF;
        END LOOP;
        DROP TABLE a_generated_register_function_map;
    END IF;
    IF to_regclass(format('%I.a_generated_register_domain_map', current_schema())) IS NOT NULL THEN
        FOR item IN SELECT domain_name FROM a_generated_register_domain_map ORDER BY domain_name LOOP
            IF to_regtype(format('%I.%I', current_schema(), item.domain_name)) IS NOT NULL THEN
                EXECUTE format('DROP DOMAIN %I.%I', current_schema(), item.domain_name);
            END IF;
        END LOOP;
        DROP TABLE a_generated_register_domain_map;
    END IF;

    -- Primitive/reference domains have no managed target-type dependency.
    FOR item IN SELECT * FROM pg_temp.tmp_types
        WHERE affected AND t_typ IN ('d', 'f', 'u') ORDER BY id
    LOOP
        sql_cmd := format('CREATE DOMAIN %I.%I AS %s%s', current_schema(), item.shadow_name,
            item.new_checks[1], coalesce((SELECT ' ' || string_agg(check_sql, ' ')
                FROM unnest(item.new_checks) WITH ORDINALITY checks(check_sql, ordinal)
                WHERE ordinal > 1), ''));
        EXECUTE sql_cmd;
    END LOOP;
    FOR item IN SELECT * FROM pg_temp.tmp_types
        WHERE affected AND t_typ IN ('r', 'c') ORDER BY CASE WHEN t_typ = 'r' THEN 0 ELSE 1 END, id
    LOOP
        EXECUTE format('CREATE TYPE %I.%I AS ()', current_schema(), item.shadow_name);
    END LOOP;
    FOR item IN SELECT * FROM pg_temp.tmp_types WHERE affected AND t_typ = 't' ORDER BY id LOOP
        EXECUTE format('CREATE TABLE %I.%I ()', current_schema(), item.shadow_name);
    END LOOP;

    -- Raw composites precede their single-field public domains.
    FOR item IN SELECT * FROM pg_temp.tmp_types WHERE affected AND t_typ = 'r' ORDER BY id LOOP
        FOR item2 IN SELECT a.* FROM unnest(item.attributes) WITH ORDINALITY a
            WHERE a.new_name IS NOT NULL ORDER BY a.ordinality
        LOOP
            type_sql := a_conf_shadow_target_type_sql(item2.new_type, item2.typ = 't');
            EXECUTE format('ALTER TYPE %I.%I ADD ATTRIBUTE %I %s',
                current_schema(), item.shadow_name, item2.new_name, type_sql);
        END LOOP;
    END LOOP;
    FOR item IN SELECT * FROM pg_temp.tmp_types WHERE affected AND t_typ = 's' ORDER BY id LOOP
        SELECT CASE WHEN affected THEN shadow_name ELSE new_name END INTO type_sql FROM pg_temp.tmp_types
         WHERE id = '2' || right(item.id, 4) AND t_typ = 'r' AND new_name IS NOT NULL;
        IF type_sql IS NULL THEN RAISE EXCEPTION 'SINGLE_FIELD_RAW_TARGET_MISSING: %', item.id; END IF;
        sql_cmd := format('CREATE DOMAIN %I.%I AS %I.%I%s', current_schema(), item.shadow_name,
            current_schema(), type_sql, coalesce((SELECT ' ' || string_agg(check_sql, ' ')
                FROM unnest(item.new_checks) WITH ORDINALITY checks(check_sql, ordinal)
                WHERE ordinal > 1), ''));
        EXECUTE sql_cmd;
    END LOOP;
    FOR item IN SELECT * FROM pg_temp.tmp_types WHERE affected AND t_typ = 'c' ORDER BY id LOOP
        FOR item2 IN SELECT a.* FROM unnest(item.attributes) WITH ORDINALITY a
            WHERE a.new_name IS NOT NULL ORDER BY a.ordinality
        LOOP
            type_sql := a_conf_shadow_target_type_sql(item2.new_type, item2.typ = 't');
            EXECUTE format('ALTER TYPE %I.%I ADD ATTRIBUTE %I %s',
                current_schema(), item.shadow_name, item2.new_name, type_sql);
        END LOOP;
    END LOOP;
    FOR item IN SELECT * FROM pg_temp.tmp_types WHERE affected AND t_typ = 't' ORDER BY id LOOP
        -- Adding a constrained domain can rewrite even an empty heap. Group all
        -- columns so PostgreSQL can perform one rewrite per shadow table.
        columns_sql := '{}'::text[];
        FOR item2 IN SELECT a.* FROM unnest(item.attributes) WITH ORDINALITY a
            WHERE a.new_name IS NOT NULL ORDER BY a.ordinality
        LOOP
            -- Stable standard IDs: predefined_name$ and a root row's parent_id$ may be NULL.
            -- A union's no-selection value may be NULL; its outer array is still required.
            type_sql := a_conf_shadow_target_type_sql(item2.new_type, item2.typ = 't') ||
                CASE
                    WHEN item2.id = '-14' THEN ' NOT NULL'
                    WHEN item2.id IN ('-15', '-17') THEN ''
                    WHEN item2.new_use_for IN ('for_item','for_folder') THEN ''
                    WHEN item2.typ <> 't' AND EXISTS (
                        SELECT 1 FROM pg_temp.tmp_types field_type
                        WHERE field_type.id = item2.new_type AND field_type.t_typ IN ('u', 's')
                    ) THEN ''
                    ELSE ' NOT NULL'
                END;
            columns_sql := array_append(columns_sql, format('ADD COLUMN %I %s', item2.new_name, type_sql));
        END LOOP;
        IF cardinality(columns_sql) > 0 THEN
            EXECUTE format('ALTER TABLE %I.%I %s', current_schema(), item.shadow_name, array_to_string(columns_sql, ', '));
        END IF;
    END LOOP;

    IF fault_stage = 'after_shadow_types' THEN RAISE EXCEPTION 'FAULT_INJECTION: after_shadow_types'; END IF;

    -- Authoritative main heaps are copied exactly once. Auxiliary register heaps are rebuilt later.
    FOR item IN SELECT * FROM pg_temp.tmp_types
        WHERE affected AND t_typ = 't' AND old_name IS NOT NULL ORDER BY id
    LOOP
        IF left(item.id, 1) IN ('3', '4', '5', '6') THEN
            UPDATE tmp_conf_restructure_plan SET detail = detail || jsonb_build_object('copy', 'rebuild_auxiliary')
             WHERE type_id = item.id;
            CONTINUE;
        END IF;
        EXECUTE format('SELECT count(*) FROM %I.%I', current_schema(), item.old_name) INTO source_count;
        IF (item.typ = 'md_info_register' OR item.typ = 'md_independent_info_register' AND source_count > 0
                AND item.old_register_periodicity IS NULL)
           AND item.old_register_periodicity IS DISTINCT FROM item.new_register_periodicity
           AND (item.old_register_periodicity IS NULL OR item.new_register_periodicity IS NULL
                OR item.old_register_periodicity NOT IN ('second', 'day', 'month', 'quarter', 'year')
                OR item.new_register_periodicity NOT IN ('second', 'day', 'month', 'quarter', 'year'))
        THEN
            RAISE EXCEPTION 'UNSUPPORTED_REGISTER_PERIODICITY_CHANGE: % % -> %',
                item.old_name, item.old_register_periodicity, item.new_register_periodicity;
        END IF;
        IF item.typ IN ('md_catalog','md_characteristic_type_plan') AND
           EXISTS (SELECT FROM unnest(item.attributes) a WHERE a.old_name = 'is_group$') AND
           NOT EXISTS (SELECT FROM unnest(item.attributes) a WHERE a.new_name IN ('parent$', 'is_group$')) THEN
            EXECUTE format('SELECT EXISTS (SELECT FROM %I.%I WHERE "is_group$")', current_schema(), item.old_name) INTO logical_collision;
            IF logical_collision THEN
                RAISE EXCEPTION 'Cannot flatten % while it contains folders. Migrate the folders before publishing.', item.old_name;
            END IF;
        END IF;
        columns_sql := '{}'::text[];
        values_sql := '{}'::text[];
        group_expr := CASE
            WHEN EXISTS (SELECT FROM unnest(item.attributes) a WHERE a.old_name = 'is_group$') THEN 'source_row."is_group$"'
            WHEN EXISTS (SELECT FROM unnest(item.attributes) a WHERE a.old_name = 'parent$') THEN format(
                'EXISTS (SELECT FROM %I.%I child WHERE child."parent$" = source_row."ref$" AND child."parent$"::uuid > %L::uuid)',
                current_schema(), item.old_name, '00000000-0000-0000-0000-00000000ffff')
            ELSE 'false' END;
        FOR item2 IN SELECT a.* FROM unnest(item.attributes) WITH ORDINALITY a
            WHERE a.new_name IS NOT NULL ORDER BY a.ordinality
        LOOP
            columns_sql := columns_sql || format('%I', item2.new_name);
            IF item2.old_name IS NULL THEN
                value_expr := CASE WHEN item2.new_name = 'parent_id$' THEN 'NULL'
                    ELSE a_conf_shadow_default_expr(item2.new_type, item2.typ = 't',
                        item.new_name || '.' || item2.new_name) END;
            ELSE
                value_expr := a_conf_shadow_convert_expr(
                    format('source_row.%I', item2.old_name), item2.old_type, item2.new_type,
                    item2.typ = 't', item.new_name || '.' || item2.new_name);
            END IF;
            IF item2.old_use_for IN ('for_item','for_folder') AND item2.old_use_for IS DISTINCT FROM item2.new_use_for
               AND (item2.typ = 't' OR EXISTS (SELECT FROM pg_temp.tmp_types ft WHERE ft.id=item2.new_type AND ft.t_typ NOT IN ('u','s'))) THEN
                value_expr := format('coalesce(%s, %s)', value_expr,
                    a_conf_shadow_default_expr(item2.new_type, item2.typ = 't', item.new_name || '.' || item2.new_name));
            END IF;
            IF item2.new_use_for IN ('for_item','for_folder') THEN
                value_expr := format('CASE WHEN (%s) = %L THEN NULL ELSE %s END', group_expr, item2.new_use_for = 'for_item', value_expr);
            ELSIF item2.new_name = 'is_group$' AND item2.old_name IS NULL THEN
                value_expr := group_expr;
            END IF;
            values_sql := array_append(values_sql, value_expr);
            IF item.typ IN ('md_info_register','md_independent_info_register') AND item2.new_name = 'period$'
               AND item.old_register_periodicity IS DISTINCT FROM item.new_register_periodicity
               AND array_position(ARRAY['year', 'quarter', 'month', 'day', 'second'], item.new_register_periodicity)
                   < array_position(ARRAY['year', 'quarter', 'month', 'day', 'second'], item.old_register_periodicity)
            THEN
                values_sql[array_upper(values_sql, 1)] := format('date_trunc(%L, %s)::%s',
                    item.new_register_periodicity, values_sql[array_upper(values_sql, 1)],
                    a_conf_shadow_target_type_sql(item2.new_type, false));
            END IF;
        END LOOP;
        sql_cmd := format('INSERT INTO %I.%I (%s) SELECT %s FROM %I.%I source_row',
            current_schema(), item.shadow_name, array_to_string(columns_sql, ', '),
            array_to_string(values_sql, ', '), current_schema(), item.old_name);
        EXECUTE sql_cmd;
        -- Disconnected cycles and dangling legacy parents have no path from a root.
        IF item.typ IN ('md_catalog','md_characteristic_type_plan') AND source_count > 0 AND
           EXISTS (SELECT FROM unnest(item.attributes) a WHERE a.old_name = 'parent$') AND
           EXISTS (SELECT FROM unnest(item.attributes) a WHERE a.new_name = 'is_group$' AND a.old_name IS NULL) THEN
            EXECUTE format('WITH RECURSIVE reachable(ref) AS (
                SELECT "ref$" FROM %1$I.%2$I WHERE "parent$"::uuid <= %3$L::uuid
                UNION ALL SELECT child."ref$" FROM %1$I.%2$I child JOIN reachable r ON child."parent$"=r.ref)
                SELECT count(*) <> $1 FROM reachable', current_schema(), item.shadow_name,
                '00000000-0000-0000-0000-00000000ffff') INTO logical_collision USING source_count;
            IF logical_collision THEN
                RAISE EXCEPTION 'Cannot enable folders in % with a dangling parent or hierarchy cycle', item.old_name;
            END IF;
        END IF;
        IF item.typ IN ('md_info_register','md_independent_info_register') AND source_count > 0
           AND item.old_register_periodicity IS DISTINCT FROM item.new_register_periodicity
        THEN
            EXECUTE format(
                'SELECT EXISTS (SELECT 1 FROM %I.%I GROUP BY %s HAVING count(*) > 1)',
                current_schema(), item.shadow_name,
                (SELECT string_agg(format('%I', a.new_name), ', ' ORDER BY a.ordinality)
                   FROM unnest(item.attributes) WITH ORDINALITY a
                  WHERE a.new_name IS NOT NULL AND (a.typ = 'd' OR a.new_name = 'period$')))
            INTO logical_collision;
            IF logical_collision THEN
                IF item.new_register_periodicity IS NULL THEN
                    RAISE EXCEPTION 'UNSUPPORTED_REGISTER_PERIODICITY_CHANGE: % has multiple periods per dimension key', item.old_name;
                END IF;
                RAISE EXCEPTION 'REGISTER_PERIODICITY_KEY_COLLISION: % % -> %',
                    item.old_name, item.old_register_periodicity, item.new_register_periodicity;
            END IF;
        END IF;
        EXECUTE format('SELECT count(*) FROM %I.%I', current_schema(), item.shadow_name) INTO target_count;
        IF source_count <> target_count THEN
            RAISE EXCEPTION 'ROW_COUNT_MISMATCH: % source %, target %', item.old_name, source_count, target_count;
        END IF;
        UPDATE tmp_conf_restructure_plan SET detail = detail || jsonb_build_object(
            'source_rows', source_count, 'target_rows', target_count, 'copy', 'typed_insert_select')
         WHERE type_id = item.id;
        IF fault_stage = 'during_copy' THEN RAISE EXCEPTION 'FAULT_INJECTION: during_copy'; END IF;
    END LOOP;

    -- Build target primary keys after copy and before cutover.
    FOR item IN SELECT * FROM pg_temp.tmp_types WHERE affected AND t_typ = 't' ORDER BY id LOOP
        primary_key_fields := CASE
            WHEN item.typ IN ('md_site', 'md_catalog', 'md_document', 'md_enum', 'md_characteristic_type_plan', 'md_exchange_plan', 'md_settings')
                THEN ARRAY['ref$']::text[]
            WHEN left(item.id, 1) IN ('3', '4') AND item.typ IN ('md_info_register','md_independent_info_register') THEN
                ARRAY(SELECT a.new_name FROM unnest(item.attributes) WITH ORDINALITY a
                    WHERE a.typ = 'd' AND a.new_name IS NOT NULL ORDER BY a.ordinality) ||
                CASE WHEN item.typ = 'md_independent_info_register' THEN ARRAY['period$']::text[]
                     ELSE ARRAY['period$', 'recorder$', 'rn$']::text[] END
            WHEN left(item.id, 1) = '5' AND item.typ = 'md_accumulation_register' THEN
                ARRAY['period$']::text[] || ARRAY(SELECT a.new_name FROM unnest(item.attributes) WITH ORDINALITY a
                    WHERE a.typ = 'd' AND a.new_name IS NOT NULL ORDER BY a.ordinality)
            WHEN left(item.id, 1) = '6' AND item.typ = 'md_turnover_register' THEN
                ARRAY['period$']::text[] || ARRAY(SELECT a.new_name FROM unnest(item.attributes) WITH ORDINALITY a
                    WHERE a.typ = 'd' AND a.new_name IS NOT NULL ORDER BY a.ordinality)
            WHEN item.typ = 'md_independent_info_register' THEN
                CASE WHEN item.new_register_periodicity IS NULL THEN '{}'::text[] ELSE ARRAY['period$'] END ||
                ARRAY(SELECT a.new_name FROM unnest(item.attributes) WITH ORDINALITY a
                    WHERE a.typ = 'd' AND a.new_name IS NOT NULL ORDER BY a.ordinality)
            WHEN item.typ IN ('md_info_register', 'md_accumulation_register', 'md_turnover_register') THEN
                ARRAY['recorder$']::text[] || CASE WHEN EXISTS (
                    SELECT 1 FROM unnest(item.attributes) a WHERE a.new_name = 'rn$')
                    THEN ARRAY['rn$']::text[] ELSE '{}'::text[] END
            ELSE NULL::text[] END;
        IF primary_key_fields IS NULL OR cardinality(primary_key_fields) = 0 THEN
            RAISE EXCEPTION 'PRIMARY_KEY_RULE_MISSING: %/%', item.new_name, item.typ;
        END IF;
        EXECUTE format('ALTER TABLE %I.%I ADD CONSTRAINT %I PRIMARY KEY (%s)',
            current_schema(), item.shadow_name, upper('pk_' || item.id),
            (SELECT string_agg(format('%I', field_name), ', ') FROM unnest(primary_key_fields) field_name));
    END LOOP;

    -- Build every compatible configuration-owned secondary index before cutover.  The
    -- deparsed suffix retains access method, operator classes, INCLUDE columns, storage
    -- parameters, tablespace and predicate.  CREATE itself validates the expression and
    -- uniqueness against the converted target rows.
    FOR item IN SELECT * FROM tmp_conf_shadow_index_state ORDER BY old_table_name, index_name LOOP
        sql_cmd := format('CREATE %sINDEX %I ON %I.%I %s',
            CASE WHEN item.indisunique THEN 'UNIQUE ' ELSE '' END,
            item.shadow_index_name, current_schema(), item.shadow_table_name,
            item.definition_suffix);
        EXECUTE sql_cmd;
        IF item.index_comment IS NOT NULL THEN
            EXECUTE format('COMMENT ON INDEX %I.%I IS %L',
                current_schema(), item.shadow_index_name, item.index_comment);
        END IF;
    END LOOP;
    UPDATE tmp_conf_restructure_plan plan
       SET detail = detail || jsonb_build_object('configuration_indexes', coalesce((
           SELECT jsonb_agg(jsonb_build_object(
               'name', copied_index.index_name,
               'definition', copied_index.index_definition
           ) ORDER BY copied_index.index_name)
             FROM tmp_conf_shadow_index_state copied_index
            WHERE copied_index.type_id = plan.type_id
       ), '[]'::jsonb))
     WHERE plan.action = 'SHADOW_REBUILD';
    IF fault_stage = 'after_indexes' THEN RAISE EXCEPTION 'FAULT_INJECTION: after_indexes'; END IF;

    -- A retired heap may store another replaced heap's row type. PostgreSQL resolves
    -- dependencies inside the group and still protects every external object with RESTRICT.
    SELECT string_agg(format('%I.%I', current_schema(), old_name), ', ' ORDER BY old_name)
      INTO sql_cmd
      FROM pg_temp.tmp_types
     WHERE t_typ = 't' AND old_name IS NOT NULL AND (affected OR new_name IS NULL);
    IF sql_cmd IS NOT NULL THEN EXECUTE 'DROP TABLE ' || sql_cmd || ' RESTRICT'; END IF;
    IF fault_stage = 'after_drop_old' THEN RAISE EXCEPTION 'FAULT_INJECTION: after_drop_old'; END IF;

    CREATE TEMPORARY TABLE tmp_conf_shadow_pending_drop ON COMMIT DROP AS
    SELECT id, tt_typ, old_name FROM pg_temp.tmp_types
     WHERE t_typ <> 't' AND old_name IS NOT NULL AND (affected OR new_name IS NULL);
    LOOP
        SELECT count(*) INTO pending_count FROM tmp_conf_shadow_pending_drop;
        EXIT WHEN pending_count = 0;
        progress_count := 0;
        FOR item IN SELECT * FROM tmp_conf_shadow_pending_drop ORDER BY id LOOP
            BEGIN
                EXECUTE format('DROP %s %I.%I RESTRICT', item.tt_typ, current_schema(), item.old_name);
                DELETE FROM tmp_conf_shadow_pending_drop WHERE id = item.id;
                progress_count := progress_count + 1;
            EXCEPTION WHEN dependent_objects_still_exist THEN
                NULL;
            END;
        END LOOP;
        IF progress_count = 0 THEN
            SELECT * INTO item FROM tmp_conf_shadow_pending_drop ORDER BY id LIMIT 1;
            RAISE EXCEPTION 'PROTECTED_DEPENDENCY: cannot drop managed % %', item.tt_typ, item.old_name;
        END IF;
    END LOOP;

    -- Metadata-only object/field renames preserve the old heap and OID.
    FOR item IN SELECT * FROM pg_temp.tmp_types
        WHERE NOT affected AND old_name IS NOT NULL AND new_name IS NOT NULL
          AND old_name IS DISTINCT FROM new_name ORDER BY id
    LOOP
        EXECUTE format('ALTER %s %I.%I RENAME TO %I', item.tt_typ, current_schema(), item.old_name,
            '$r1_' || item.id);
    END LOOP;
    FOR item IN SELECT * FROM pg_temp.tmp_types
        WHERE NOT affected AND old_name IS NOT NULL AND new_name IS NOT NULL
          AND old_name IS DISTINCT FROM new_name ORDER BY id
    LOOP
        EXECUTE format('ALTER %s %I.%I RENAME TO %I', item.tt_typ, current_schema(), '$r1_' || item.id,
            item.new_name);
    END LOOP;
    FOR item IN SELECT * FROM pg_temp.tmp_types
        WHERE NOT affected AND old_name IS NOT NULL AND new_name IS NOT NULL ORDER BY id
    LOOP
        FOR item2 IN SELECT a.* FROM unnest(item.attributes) WITH ORDINALITY a
            WHERE a.old_name IS NOT NULL AND a.new_name IS NOT NULL
              AND a.old_name IS DISTINCT FROM a.new_name ORDER BY a.ordinality
        LOOP
            EXECUTE format('ALTER %s %I.%I RENAME %s %I TO %I',
                CASE WHEN item.t_typ = 't' THEN 'TABLE' ELSE 'TYPE' END,
                current_schema(), item.new_name,
                CASE WHEN item.t_typ = 't' THEN 'COLUMN' ELSE 'ATTRIBUTE' END,
                item2.old_name, '$r1_' || item2.id);
        END LOOP;
        FOR item2 IN SELECT a.* FROM unnest(item.attributes) WITH ORDINALITY a
            WHERE a.old_name IS NOT NULL AND a.new_name IS NOT NULL
              AND a.old_name IS DISTINCT FROM a.new_name ORDER BY a.ordinality
        LOOP
            EXECUTE format('ALTER %s %I.%I RENAME %s %I TO %I',
                CASE WHEN item.t_typ = 't' THEN 'TABLE' ELSE 'TYPE' END,
                current_schema(), item.new_name,
                CASE WHEN item.t_typ = 't' THEN 'COLUMN' ELSE 'ATTRIBUTE' END,
                '$r1_' || item2.id, item2.new_name);
        END LOOP;
    END LOOP;

    -- Target type names are metadata-defined (Raw_ keeps its mixed-case prefix); uppercase is transient only.
    FOR item IN SELECT * FROM pg_temp.tmp_types
        WHERE affected AND t_typ <> 't' ORDER BY CASE WHEN t_typ = 's' THEN 0 ELSE 1 END, id
    LOOP
        EXECUTE format('ALTER %s %I.%I RENAME TO %I', item.tt_typ, current_schema(), item.shadow_name, item.new_name);
    END LOOP;
    FOR item IN SELECT * FROM pg_temp.tmp_types WHERE affected AND t_typ = 't' ORDER BY id LOOP
        EXECUTE format('ALTER TABLE %I.%I RENAME TO %I', current_schema(), item.shadow_name, item.new_name);
        EXECUTE format('ALTER TABLE %I.%I RENAME CONSTRAINT %I TO %I', current_schema(), item.new_name,
            upper('pk_' || item.id), 'pk_' || item.id);
    END LOOP;
    FOR item IN SELECT * FROM tmp_conf_shadow_index_state ORDER BY old_table_name, index_name LOOP
        EXECUTE format('ALTER INDEX %I.%I RENAME TO %I',
            current_schema(), item.shadow_index_name, item.index_name);
    END LOOP;
    IF fault_stage = 'after_rename' THEN RAISE EXCEPTION 'FAULT_INJECTION: after_rename'; END IF;

    FOR item IN SELECT s.*, pg_get_userbyid(s.relowner) AS owner_name
        FROM tmp_conf_shadow_table_state s ORDER BY s.id
    LOOP
        EXECUTE format('ALTER TABLE %I.%I OWNER TO %I', current_schema(), item.new_name, item.owner_name);
        FOR item2 IN
            SELECT acl.grantee, acl.privilege_type, acl.is_grantable,
                   CASE WHEN acl.grantee = 0 THEN 'PUBLIC' ELSE quote_ident(pg_get_userbyid(acl.grantee)) END AS grantee_sql
              FROM aclexplode(item.relacl) acl
             WHERE acl.grantee <> item.relowner
             ORDER BY acl.grantee, acl.privilege_type
        LOOP
            EXECUTE format('GRANT %s ON TABLE %I.%I TO %s%s', item2.privilege_type,
                current_schema(), item.new_name, item2.grantee_sql,
                CASE WHEN item2.is_grantable THEN ' WITH GRANT OPTION' ELSE '' END);
        END LOOP;
        IF item.relrowsecurity THEN
            EXECUTE format('ALTER TABLE %I.%I ENABLE ROW LEVEL SECURITY', current_schema(), item.new_name);
        END IF;
        IF item.relforcerowsecurity THEN
            EXECUTE format('ALTER TABLE %I.%I FORCE ROW LEVEL SECURITY', current_schema(), item.new_name);
        END IF;
    END LOOP;

    UPDATE tmp_conf_restructure_plan SET detail = detail || jsonb_build_object(
        'protocol', 1,
        'snapshot_revision', (SELECT publication_revision FROM pg_temp.tmp_conf_restructure_snapshot),
        'snapshot_fingerprint', (SELECT managed_fingerprint FROM pg_temp.tmp_conf_restructure_snapshot),
        'target_fingerprint', md5((in_json -> 'types')::text))
     WHERE action <> 'UNCHANGED';
    CALL a_log_debug(result.msg, ctx.is_debug, 'shadow restructuring completed');
END;
$$;
