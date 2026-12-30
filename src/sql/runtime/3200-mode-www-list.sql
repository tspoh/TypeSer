-- Trusted metadata resolution shared by projection, filters and order.
CREATE OR REPLACE FUNCTION a_list_root_field(in_context jsonb, in_field_id text) RETURNS jsonb AS
$$
DECLARE
    v_column_field_id text;
    v_column_ordinal integer;
    v_column_field_name text;
    v_column_field_typ a_attr_typ;
    v_column_field_type_id text;
    v_column_field_type_t_typ a_t_typ;
    v_schema_field jsonb;
    v_schema_field_name text;
    v_schema_value_type_id text;
    v_schema_source_type_ref text;
    v_schema_source_type_id text;
    v_schema_source_field_name text;
    v_schema_value_role_code text;
    v_actual_field_type_id text;
    v_actual_field_type_t_typ a_t_typ;
    v_actual_field_is_array boolean;

    v_custom_query boolean := (in_context ->> 'custom')::boolean;
    v_main_type_id text;
    v_source_relation_oid oid;
    v_view_fields jsonb;
    v_schema_item_field_name text;
    v_schema_field_field_name text;
    v_schema_field_value_type_name text;
    v_schema_field_source_type_name text;
    v_schema_field_source_field_name text;
    v_schema_field_value_role_name text;
    v_field_expr text;
    v_audit_targets jsonb;
BEGIN
    v_column_field_id := in_field_id;
    v_main_type_id:=in_context ->> 'v_main_type_id';
    v_source_relation_oid:=(in_context ->> 'v_source_relation_oid')::oid;
    v_view_fields:=in_context -> 'v_view_fields';
    v_schema_item_field_name:=in_context ->> 'v_schema_item_field_name';
    v_schema_field_field_name:=in_context ->> 'v_schema_field_field_name';
    v_schema_field_value_type_name:=in_context ->> 'v_schema_field_value_type_name';
    v_schema_field_source_type_name:=in_context ->> 'v_schema_field_source_type_name';
    v_schema_field_source_field_name:=in_context ->> 'v_schema_field_source_field_name';
    v_schema_field_value_role_name:=in_context ->> 'v_schema_field_value_role_name';
        IF v_custom_query THEN
            IF v_column_field_id !~ '^[1-9][0-9]*$' OR length(v_column_field_id) > 9 THEN
                RAISE EXCEPTION USING MESSAGE = 'Custom-query View column id must be a positive fields$ ordinal';
            END IF;
            v_column_ordinal := v_column_field_id::integer;
            IF v_column_ordinal > jsonb_array_length(v_view_fields) THEN
                RAISE EXCEPTION USING MESSAGE = 'Custom-query View column ordinal is unavailable in fields$: ' || v_column_field_id;
            END IF;
            v_schema_field := (v_view_fields -> (v_column_ordinal - 1)) ->
                v_schema_item_field_name;
            IF jsonb_typeof(v_schema_field) <> 'object' THEN
                RAISE EXCEPTION USING MESSAGE = 'Custom-query View fields$ row is not a field: ' || v_column_field_id;
            END IF;
            v_schema_field_name := v_schema_field ->> v_schema_field_field_name;
            v_schema_value_type_id := nullif(v_schema_field ->> v_schema_field_value_type_name, '');
            v_schema_source_type_ref := nullif(v_schema_field ->> v_schema_field_source_type_name, '');
            v_schema_source_field_name := nullif(v_schema_field ->> v_schema_field_source_field_name, '');
            v_schema_value_role_code := nullif(nullif(v_schema_field ->> v_schema_field_value_role_name, ''), '0');

            SELECT a.attname::text AS field_name,
                   tm.id AS field_type_id,
                   tm.t_typ AS field_type_t_typ,
                   field_type.typcategory = 'A' AND field_type.typelem <> 0::oid AS field_is_array
              INTO v_column_field_name,
                   v_actual_field_type_id,
                   v_actual_field_type_t_typ,
                   v_actual_field_is_array
              FROM pg_attribute a
              JOIN pg_type field_type ON field_type.oid = a.atttypid
             JOIN a_type_map tm
                ON tm.type_oid = CASE
                    WHEN field_type.typcategory = 'A' AND field_type.typelem <> 0::oid
                        THEN field_type.typelem
                    ELSE a.atttypid
                END
               AND tm.id ~ '^([0-9a-f]{4}|1[0-9a-f]{4})$'
             WHERE a.attrelid = v_source_relation_oid
               AND a.attname = v_schema_field_name
               AND a.attnum > 0
               AND NOT a.attisdropped;
            IF NOT FOUND THEN
                RAISE EXCEPTION USING MESSAGE = 'Custom-query View fields$ alias is unavailable in the published View: ' || v_schema_field_name;
            END IF;

            IF v_schema_value_role_code IS NULL AND v_schema_value_type_id IS NULL THEN
                IF v_schema_source_type_ref IS NULL THEN
                    v_schema_source_type_id := v_main_type_id;
                ELSIF v_schema_source_type_ref ~ '^[0-9a-f]{4}$' THEN
                    v_schema_source_type_id := a_www_physical_type_id('1', v_schema_source_type_ref);
                ELSIF v_schema_source_type_ref ~ '^1[0-9a-f]{4}$' THEN
                    v_schema_source_type_id := v_schema_source_type_ref;
                ELSE
                    RAISE EXCEPTION USING MESSAGE = 'Custom-query View source type is invalid: ' || v_schema_field_name;
                END IF;
                IF v_schema_source_type_id IS NULL THEN
                    RAISE EXCEPTION USING MESSAGE = 'Custom-query View field ' || v_schema_field_name ||
                        ' needs source_type$ because the View has no main_table$';
                END IF;
                v_schema_source_field_name := coalesce(v_schema_source_field_name, v_schema_field_name);
                SELECT fm.field_typ, fm.field_type_id, fm.field_type_t_typ
                  INTO v_column_field_typ,
                       v_column_field_type_id,
                       v_column_field_type_t_typ
                  FROM a_type_field_map fm
                 WHERE fm.owner_id = v_schema_source_type_id
                   AND fm.field_name = v_schema_source_field_name;
                IF NOT FOUND THEN
                    RAISE EXCEPTION USING MESSAGE = 'Custom-query View source metadata field is unavailable: ' ||
                        coalesce(v_schema_source_type_id, '<no source type>') || '.' || v_schema_source_field_name;
                END IF;
            ELSIF v_schema_value_role_code IS NOT NULL AND v_schema_value_type_id IS NOT NULL AND
                  v_schema_source_type_ref IS NULL AND v_schema_source_field_name IS NULL THEN
                IF v_schema_value_type_id !~ '^([0-9a-f]{4}|1[0-9a-f]{4})$' THEN
                    RAISE EXCEPTION USING MESSAGE = 'Custom-query View fields$ value type is invalid: ' || v_column_field_id;
                END IF;
                IF v_schema_value_role_code !~ '^-[1-9][0-9]*$' THEN
                    RAISE EXCEPTION USING MESSAGE = 'Custom-query View fields$ value role is invalid: ' || v_column_field_id;
                END IF;
                SELECT capability.field_typ
                  INTO v_column_field_typ
                  FROM a_dynamic_query_value_role_map capability
                 WHERE capability.value_type_id = v_schema_value_type_id
                   AND capability.is_array = v_actual_field_is_array
                   AND capability.value_role_code = v_schema_value_role_code::integer;
                IF NOT FOUND THEN
                    RAISE EXCEPTION USING MESSAGE = 'Custom-query View fields$ value role/type pair is not a published capability: ' ||
                        v_schema_field_name;
                END IF;
                v_column_field_type_id := v_schema_value_type_id;
                v_column_field_type_t_typ := v_actual_field_type_t_typ;
            ELSE
                RAISE EXCEPTION USING MESSAGE = 'Custom-query View field must contain either source metadata or value_role$/value_type$: ' ||
                    v_schema_field_name;
            END IF;

            IF v_column_field_type_id <> v_actual_field_type_id OR
               (v_column_field_typ = 't') IS DISTINCT FROM v_actual_field_is_array THEN
                RAISE EXCEPTION USING MESSAGE = 'Custom-query View fields$ role/type does not match the published View: ' || v_schema_field_name;
            END IF;
        ELSE
            SELECT fm.field_name, fm.field_typ, fm.field_type_id, fm.field_type_t_typ
              INTO v_column_field_name,
                   v_column_field_typ,
                   v_column_field_type_id,
                   v_column_field_type_t_typ
              FROM a_type_field_map fm
             WHERE fm.owner_id = v_main_type_id AND fm.field_id = v_column_field_id;
            IF NOT FOUND THEN
                RAISE EXCEPTION USING MESSAGE = 'View column field id is unavailable for the main table';
            END IF;
        END IF;

        v_field_expr := format('(r).%I', v_column_field_name);
        -- The audit-reference type tolerates retired targets; ordinary references remain strict.
        -- Apply before projection/filter/order so every use sees the same RLS-safe value.
        IF v_column_field_typ <> 't' AND EXISTS (
            SELECT 1 FROM a_type_map WHERE id = v_column_field_type_id
              AND type_name = 'sys_event_log_object' AND typ = 'md_ref_union'
        ) THEN
            SELECT coalesce(jsonb_object_agg(tm.id,
                       jsonb_build_array(current_schema(), tm.type_name, fm.field_name)), '{}'::jsonb)
              INTO v_audit_targets
              FROM a_type_map tm
              JOIN a_type_field_map fm ON fm.owner_id = tm.id AND fm.field_id = '-1'
             WHERE tm.pg_object_kind = 'table'
               AND (in_context ->> 'site')::uuid = ANY(tm.sites);
            v_field_expr := format('%I.a_event_log_object_ref((%s)::uuid, %L::jsonb)',
                current_schema(), v_field_expr, v_audit_targets);
        END IF;

    RETURN jsonb_build_object('expr', v_field_expr, 'name', v_column_field_name, 'type', v_column_field_type_id, 'role', v_column_field_typ, 'storage', v_column_field_type_t_typ,
        'metadata', CASE WHEN v_custom_query THEN jsonb_build_object('title',coalesce(nullif(
            v_schema_field ->> a_www_field_name(a_www_type_suffix_from_code(-1147),'2'),''),v_column_field_name))
            ELSE a_view_field_metadata(v_main_type_id,v_column_field_id) END);
END;
$$ LANGUAGE plpgsql;

-- Configuration default accepted for the first flat-list API. Normalize text once
-- for both predicates and order; browser locale never participates in execution.
CREATE COLLATION IF NOT EXISTS a_list_text (provider = icu, locale = 'en-US', deterministic = true);

CREATE OR REPLACE FUNCTION a_list_text_expr(in_expr text) RETURNS text AS
$$ SELECT format('upper(rtrim((%s)::text) COLLATE %I.a_list_text) COLLATE %I.a_list_text',
                 in_expr, current_schema(), current_schema()) $$ LANGUAGE sql STABLE;

-- Compile the same published scalar format that a field uses, retaining an applicable zero or empty date.
CREATE OR REPLACE FUNCTION a_list_group_caption(in_type text, in_expr text) RETURNS text LANGUAGE plpgsql STABLE AS $$
DECLARE settings jsonb := a_view_group_format(in_type);
BEGIN
    CASE settings->>'kind'
        WHEN 'boolean' THEN RETURN format('CASE (%s) WHEN true THEN %L WHEN false THEN %L END',
            in_expr,settings->>'true_text',settings->>'false_text');
        WHEN 'number' THEN RETURN format('%I.a_presentation_number((%s)::numeric,%s,%L,%L,%L)',
            current_schema(),in_expr,(settings->>'precision')::integer,settings->>'group',settings->>'decimal',nullif(settings->>'zero',''));
        WHEN 'temporal' THEN
            IF settings->>'temporal_kind'='time' THEN in_expr:=format('date %L + (%s)::time','0001-01-01',in_expr); END IF;
            RETURN format('%I.a_presentation_temporal((%s)::timestamp,%L::jsonb)',current_schema(),in_expr,(settings || '{"show_empty":true}')::text);
        ELSE RETURN format('(%s)::text',in_expr);
    END CASE;
END $$;

CREATE OR REPLACE PROCEDURE a_list_join(
    in_context jsonb, in_ref_expr text, in_target text, INOUT io_plan jsonb, OUT out_alias text
) AS $$
DECLARE
    target record;
    join_key text := in_target || ':' || in_ref_expr;
BEGIN
    out_alias := io_plan -> 'join_keys' ->> join_key;
    IF out_alias IS NOT NULL THEN RETURN; END IF;
    SELECT tm.type_name, fm.field_name AS ref_name INTO target
      FROM a_type_map tm JOIN a_type_field_map fm ON fm.owner_id = tm.id AND fm.field_id = '-1'
     WHERE tm.id = in_target AND tm.t_typ = 't' AND
           (in_context ->> 'site')::uuid = ANY(tm.sites);
    IF NOT FOUND THEN RAISE EXCEPTION 'Reference path target is unavailable for this site'; END IF;
    IF (SELECT count(*) FROM jsonb_object_keys(io_plan -> 'join_keys')) >= 128 THEN
        RAISE EXCEPTION 'View request exceeds the reference join limit';
    END IF;
    out_alias := '__j' || (SELECT count(*) FROM jsonb_object_keys(io_plan -> 'join_keys'));
    io_plan := jsonb_set(io_plan, ARRAY['join_keys', join_key], to_jsonb(out_alias));
    io_plan := jsonb_set(io_plan, '{joins}', to_jsonb((io_plan ->> 'joins') || format(
        ' LEFT JOIN %I.%I AS %I ON (%I).%I = (%s)::uuid ',
        current_schema(), target.type_name, out_alias, out_alias, target.ref_name, in_ref_expr)));
END;
$$ LANGUAGE plpgsql;

-- Resolve a path tail on a concrete table; embedded objects/collections are not hops.
CREATE OR REPLACE PROCEDURE a_list_table_path(
    in_context jsonb, in_owner text, in_alias text, in_path jsonb,
    INOUT io_plan jsonb, OUT out_field jsonb
) AS $$
DECLARE
    descriptor record;
BEGIN
    IF in_path ->> 0 = '-18' THEN
        SELECT id, t_typ INTO descriptor FROM a_type_map WHERE type_name = 'sys_string' AND typ = 'md_string';
        out_field := jsonb_build_object('expr', format('%I.presentation(%I)', current_schema(), in_alias),
            'name', 'presentation', 'type', descriptor.id, 'role', 's', 'storage', descriptor.t_typ);
    ELSE
        SELECT * INTO descriptor FROM a_type_field_map
         WHERE owner_id = in_owner AND field_id = in_path ->> 0;
        IF NOT FOUND THEN RAISE EXCEPTION 'Unavailable reference path field: %', in_path ->> 0; END IF;
        out_field := jsonb_build_object('expr', format('(%I).%I', in_alias, descriptor.field_name),
            'name', descriptor.field_name, 'type', descriptor.field_type_id,
            'role', descriptor.field_typ, 'storage', descriptor.field_type_t_typ,
            'metadata',a_view_field_metadata(in_owner, in_path ->> 0));
    END IF;
    IF jsonb_array_length(in_path) > 1 THEN
        CALL a_list_reference_path(in_context, out_field, in_path - 0, io_plan, out_field);
    END IF;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE PROCEDURE a_list_reference_path(
    in_context jsonb, in_field jsonb, in_tail jsonb, INOUT io_plan jsonb, OUT out_field jsonb
) AS $$
DECLARE
    source_type record;
    branch_type text;
    ref_expr text := in_field ->> 'expr';
    target record;
    joined_alias text;
    branch jsonb;
    result_type text;
    result_role text;
    result_storage text;
    branches text := '';
BEGIN
    IF in_field ->> 'role' IN ('t', 'q') THEN RAISE EXCEPTION 'Collections and type tokens are not reference paths'; END IF;
    SELECT * INTO source_type FROM a_type_map WHERE id = in_field ->> 'type';
    IF source_type.typ = 'md_scalar_ref_union' AND source_type.t_typ = 'c' THEN
        SELECT field_type_id INTO branch_type FROM a_type_field_map WHERE owner_id = source_type.id AND field_id = 'r';
        ref_expr := format('(%s).r', ref_expr);
        SELECT * INTO source_type FROM a_type_map WHERE id = branch_type;
    END IF;
    IF source_type.t_typ NOT IN ('f', 'u') OR source_type.t_typ IS NULL THEN
        RAISE EXCEPTION 'Path traversal requires a reference field';
    END IF;
    FOR target IN
        SELECT tm.id FROM a_type_map tm WHERE tm.id = ANY(source_type.reference_type_ids)
          AND (in_context ->> 'site')::uuid = ANY(tm.sites) ORDER BY tm.id
    LOOP
        CALL a_list_join(in_context, ref_expr, target.id, io_plan, joined_alias);
        CALL a_list_table_path(in_context, target.id, joined_alias, in_tail, io_plan, branch);
        IF result_type IS NOT NULL AND (result_type <> branch ->> 'type' OR result_role <> branch ->> 'role') THEN
            RAISE EXCEPTION 'Union path has incompatible concrete field descriptors';
        END IF;
        result_type := branch ->> 'type'; result_role := branch ->> 'role'; result_storage := branch ->> 'storage';
        branches := branches || format(' WHEN right((%s)::text, 4) = %L THEN %s', ref_expr, right(target.id, 4), branch ->> 'expr');
    END LOOP;
    IF result_type IS NULL THEN RAISE EXCEPTION 'Reference path has no admitted target'; END IF;
    out_field := jsonb_build_object('expr', 'CASE' || branches || ' ELSE NULL END',
        'name', branch ->> 'name', 'type', result_type, 'role', result_role, 'storage', result_storage);
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION a_list_settings_field_path(in_field jsonb) RETURNS jsonb
LANGUAGE sql IMMUTABLE AS $$
    -- Persisted ordinary fields include an empty definition and a zero binding.
    SELECT CASE WHEN in_field ->> '2' IS NOT NULL OR in_field -> '3' <> '0'::jsonb THEN
        jsonb_build_object('path', in_field -> '1', 'definition', in_field -> '2', 'binding', in_field -> '3')
        ELSE in_field -> '1' END
$$;

CREATE OR REPLACE PROCEDURE a_list_characteristic_path(in_context jsonb, in_path jsonb,
    INOUT io_plan jsonb, OUT out_field jsonb)
LANGUAGE plpgsql AS $$
DECLARE
    binding jsonb := a_characteristic_binding('object', in_context ->> 'v_main_type_id');
    definition jsonb;
    member jsonb;
    definition_ref uuid;
    object_ref text;
    join_key text;
    value_alias text;
    reference_alias text;
    value_expr text;
    owner_check text;
    storage a_t_typ;
BEGIN
    IF binding IS NULL OR (in_context ->> 'custom')::boolean OR
        (SELECT count(*) FROM jsonb_object_keys(in_path)) <> 3 OR
        in_path -> 'path' IS DISTINCT FROM '[-1]'::jsonb OR
        in_path -> 'binding' IS DISTINCT FROM binding -> 'id' OR
        jsonb_typeof(in_path -> 'definition') IS DISTINCT FROM 'string' OR
        (in_path ->> 'definition') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' OR
        right(in_path ->> 'definition', 4) IS DISTINCT FROM right(binding ->> 'plan_type', 4) THEN
        RAISE EXCEPTION 'Characteristic list field is unavailable';
    END IF;
    definition_ref := (in_path ->> 'definition')::uuid;
    SELECT item.value INTO definition FROM jsonb_array_elements(in_context -> 'characteristics') AS item(value)
        WHERE item.value ->> 'reference' = definition_ref::text;
    IF NOT FOUND THEN RAISE EXCEPTION 'Characteristic list field is unavailable'; END IF;
    member := binding #> ARRAY['members', definition ->> 'type_id'];
    SELECT t_typ INTO STRICT storage FROM a_type_map WHERE id = member ->> 'type';

    object_ref := format('(r).%I', in_context ->> 'ref_field');
    join_key := 'characteristic:' || definition_ref::text;
    value_alias := io_plan -> 'join_keys' ->> join_key;
    IF value_alias IS NULL THEN
        IF (SELECT count(*) FROM jsonb_object_keys(io_plan -> 'join_keys')) >= 128 THEN
            RAISE EXCEPTION 'View request exceeds the reference join limit';
        END IF;
        value_alias := '__j' || (SELECT count(*) FROM jsonb_object_keys(io_plan -> 'join_keys'));
        io_plan := jsonb_set(io_plan, ARRAY['join_keys', join_key], to_jsonb(value_alias));
        io_plan := jsonb_set(io_plan, '{joins}', to_jsonb((io_plan ->> 'joins') || format(
            ' LEFT JOIN %I.%I AS %I ON %I.%I = %s AND %I.%I = %L::uuid ',
            current_schema(), binding ->> 'register_table', value_alias, value_alias, binding ->> 'register_object',
            object_ref, value_alias, binding ->> 'register_property', definition_ref)));
    END IF;
    value_expr := format('((%I).%I).%I', value_alias, binding ->> 'register_value', member ->> 'branch');
    IF member ->> 'branch' = 'r' THEN
        CALL a_list_join(in_context, value_expr, member ->> 'reference_type', io_plan, reference_alias);
        value_expr := format('(%I).%I', reference_alias, a_www_field_name(member ->> 'reference_type', '-1'));
        IF member ? 'choice_owner' THEN
            value_expr := format('CASE WHEN (%I).%I = %L::uuid THEN %s END',
                reference_alias, member ->> 'choice_owner', definition_ref, value_expr);
        END IF;
    END IF;
    out_field := jsonb_build_object('expr', value_expr, 'name', 'characteristic', 'type', member ->> 'type',
        'role', 'a', 'storage', storage, 'metadata', jsonb_build_object('title', definition ->> 'title'));
END;
$$;

CREATE OR REPLACE PROCEDURE a_list_resolve_path(
    in_context jsonb, in_path jsonb, INOUT io_plan jsonb, OUT out_field jsonb
) AS $$
DECLARE
    joined_alias text;
BEGIN
    IF jsonb_typeof(in_path) = 'object' THEN
        out_field := io_plan -> 'paths' -> in_path::text;
        IF out_field IS NULL THEN
            CALL a_list_characteristic_path(in_context, in_path, io_plan, out_field);
            io_plan := jsonb_set(io_plan, ARRAY['paths', in_path::text], out_field);
        END IF;
        RETURN;
    END IF;
    IF jsonb_typeof(in_path) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'View path must be an array'; END IF;
    IF jsonb_array_length(in_path) NOT BETWEEN 1 AND 8 OR EXISTS (
        SELECT 1 FROM jsonb_array_elements(in_path) part(value)
         WHERE jsonb_typeof(value) <> 'number' OR value::text !~ '^-?[1-9][0-9]{0,8}$'
    ) THEN RAISE EXCEPTION 'View path must contain 1 to 8 nonzero integer field ids'; END IF;
    out_field := io_plan -> 'paths' -> in_path::text;
    IF out_field IS NOT NULL THEN RETURN; END IF;
    IF in_path ->> 0 = '-18' THEN
        IF in_context ->> 'v_main_type_id' IS NULL THEN RAISE EXCEPTION 'Presentation path requires a main table'; END IF;
        joined_alias := 'r';
        IF (in_context ->> 'custom')::boolean THEN
            CALL a_list_join(in_context, format('(r).%I', in_context ->> 'ref_field'),
                in_context ->> 'v_main_type_id', io_plan, joined_alias);
        END IF;
        CALL a_list_table_path(in_context, in_context ->> 'v_main_type_id', joined_alias, in_path, io_plan, out_field);
    ELSE
        out_field := a_list_root_field(in_context, in_path ->> 0);
        IF jsonb_array_length(in_path) > 1 THEN
            CALL a_list_reference_path(in_context, out_field, in_path - 0, io_plan, out_field);
        END IF;
    END IF;
    io_plan := jsonb_set(io_plan, ARRAY['paths', in_path::text], out_field);
END;
$$ LANGUAGE plpgsql;

-- A typed value plan has a family discriminator and native comparable slots.
-- SQL NULL has no family; an unselected union has family 0. Do not default a
-- missing joined row while translating it to this plan.
CREATE OR REPLACE FUNCTION a_list_value(in_field jsonb) RETURNS jsonb AS $$
DECLARE
    descriptor record;
    branch record;
    expr text := in_field ->> 'expr';
    family text;
    rank_sql text := '';
    result jsonb := '{}';
    allowed jsonb := '[]';
    families text[] := ARRAY['b', 'n', 't', 's', 'r'];
    family_rank integer;
BEGIN
    IF in_field ->> 'role' IN ('t', 'q') THEN RAISE EXCEPTION 'Collections and type tokens cannot be compared or ordered'; END IF;
    SELECT * INTO descriptor FROM a_type_map WHERE id = in_field ->> 'type';
    IF descriptor.t_typ = 'c' AND descriptor.typ = 'md_scalar_ref_union' THEN
        FOR branch IN SELECT * FROM a_type_field_map WHERE owner_id = descriptor.id ORDER BY attnum LOOP
            family := branch.field_id;
            family_rank := array_position(families, family);
            IF family_rank IS NULL THEN RAISE EXCEPTION 'Invalid scalar/reference union branch'; END IF;
            result := result || jsonb_build_object(family, format('(%s).%I', expr, branch.field_name));
            IF branch.field_type_name = 'sys_uuid' THEN result := result || jsonb_build_object('uuid', result ->> family); END IF;
            rank_sql := rank_sql || format(' WHEN (%s).%I IS NOT NULL THEN %s', expr, branch.field_name, family_rank);
            allowed := allowed || to_jsonb(family);
        END LOOP;
        result := result || jsonb_build_object('rank', format('CASE WHEN (%s) IS NOT DISTINCT FROM NULL THEN NULL%s ELSE 0 END', expr, rank_sql));
    ELSE
        family := CASE WHEN descriptor.t_typ IN ('f', 'u') THEN 'r' ELSE
            CASE descriptor.typ WHEN 'md_boolean' THEN 'b' WHEN 'md_number' THEN 'n'
                WHEN 'md_temporal' THEN 't' WHEN 'md_string' THEN 's' END END;
        IF family IS NULL THEN RAISE EXCEPTION 'Embedded or unsupported value cannot be compared or ordered'; END IF;
        result := jsonb_build_object(family, expr, 'rank', format('CASE WHEN (%s) IS NULL THEN NULL ELSE %s END', expr, array_position(families, family)));
        IF descriptor.type_name = 'sys_uuid' THEN result := result || jsonb_build_object('uuid', expr); END IF;
        allowed := jsonb_build_array(family);
    END IF;
    IF result ? 's' THEN result := jsonb_set(result, '{s}', to_jsonb(a_list_text_expr(result ->> 's'))); END IF;
    RETURN result || jsonb_build_object('allowed', allowed, 'field', in_field,
        'native', NOT (descriptor.t_typ = 'c' AND descriptor.typ = 'md_scalar_ref_union'));
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION a_list_enum(in_value jsonb, in_type integer, in_allowed integer[]) RETURNS integer AS $$
DECLARE
    guid text := in_value #>> '{}';
    result integer;
BEGIN
    IF jsonb_typeof(in_value) IS DISTINCT FROM 'string' OR guid !~ '^00000000-0000-0000-0000-000[0-9a-f]{9}$'
        OR right(guid, 4) <> a_www_type_suffix_from_code(in_type) THEN
        RAISE EXCEPTION 'Invalid settings enum identity';
    END IF;
    result := ('x' || substring(replace(guid, '-', '') FROM 21 FOR 8))::bit(32)::integer;
    IF NOT result = ANY(in_allowed) THEN RAISE EXCEPTION 'Unsupported settings enum value: %', result; END IF;
    RETURN result;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION a_list_object(in_value jsonb, in_keys text[]) RETURNS void AS $$
BEGIN
    IF jsonb_typeof(in_value) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'Settings node must be an ID-mode object'; END IF;
    IF EXISTS (SELECT 1 FROM jsonb_object_keys(in_value) k WHERE NOT k = ANY(in_keys)) THEN
        RAISE EXCEPTION 'Unknown settings field id';
    END IF;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION a_list_literal(in_left jsonb, in_value jsonb) RETURNS jsonb AS $$
DECLARE
    descriptor record;
    family text;
    tag integer;
    payload jsonb;
    expr text;
    canonical text;
    native_oid oid;
    parent_oid oid;
    role a_attr_typ := (in_left -> 'field' ->> 'role')::a_attr_typ;
BEGIN
    SELECT * INTO descriptor FROM a_type_map WHERE id = in_left -> 'field' ->> 'type';
    IF in_value = 'null'::jsonb THEN
        RETURN jsonb_build_object('rank', '0', 'allowed', '[]'::jsonb, 'null_literal', true);
    END IF;
    IF jsonb_typeof(in_value) IS DISTINCT FROM 'array' OR jsonb_array_length(in_value) <> 2 THEN
        RAISE EXCEPTION 'Filter literal must use the scalar/reference union wire codec';
    END IF;
    IF jsonb_typeof(in_value -> 0) <> 'number' OR (in_value ->> 0) !~ '^[0-4]$' THEN RAISE EXCEPTION 'Invalid literal family'; END IF;
    tag := (in_value ->> 0)::integer;
    family := (ARRAY['r', 'b', 'n', 's', 't'])[tag + 1]; payload := in_value -> 1;
    IF NOT (in_left -> 'allowed') ? family THEN RAISE EXCEPTION 'Filter literal is incompatible with the field type'; END IF;
    IF payload = 'null'::jsonb OR
       (tag = 0 AND (jsonb_typeof(payload) <> 'string' OR payload #>> '{}' !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')) OR
       (tag = 1 AND payload NOT IN ('0'::jsonb, '1'::jsonb)) OR
       (tag = 2 AND jsonb_typeof(payload) NOT IN ('number', 'string')) OR
       (tag IN (3, 4) AND jsonb_typeof(payload) <> 'string') THEN RAISE EXCEPTION 'Malformed typed filter literal'; END IF;
    IF tag = 3 AND in_left ? 'uuid' AND in_left ? 'text_pattern' THEN
        RETURN jsonb_build_object('allowed', jsonb_build_array('s'), 's', a_list_text_expr(format('%L::text', payload #>> '{}')));
    END IF;
    -- The existing descriptor codec quotes values, casts to the exact published
    -- domain and enforces numeric/temporal/reference restrictions at execution.
    expr := a_conf_json_value_sql('field', descriptor.id, role,
        CASE WHEN descriptor.t_typ = 'c' THEN in_value ELSE payload END);
    IF descriptor.t_typ <> 'c' THEN
        -- Validate the exact metadata domain once, then embed a native constant.
        -- CoerceToDomain in a predicate prevents PG from using equality as a
        -- fixed leading key for the remaining ORDER BY keys of a B-tree.
        EXECUTE 'SELECT (' || expr || ')::text' INTO canonical;
        native_oid := descriptor.type_oid;
        LOOP
            SELECT typbasetype INTO parent_oid FROM pg_type WHERE oid = native_oid;
            EXIT WHEN parent_oid = 0;
            native_oid := parent_oid;
        END LOOP;
        expr := format('%L::%s', canonical, native_oid::regtype);
    END IF;
    RETURN a_list_value((in_left -> 'field') || jsonb_build_object('expr', expr));
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION a_list_compare(in_left jsonb, in_right jsonb, in_operator text) RETURNS text AS $$
DECLARE
    family text;
    families text[] := ARRAY['b', 'n', 't', 's', 'r'];
    branches text := '';
    lhs text;
    rhs text;
BEGIN
    IF in_operator NOT IN ('=', '<>', '<', '<=', '>', '>=') THEN RAISE EXCEPTION 'Invalid comparison operator'; END IF;
    IF in_right ->> 'null_literal' = 'true' THEN
        IF in_operator NOT IN ('=','<>') THEN RETURN 'NULL::boolean'; END IF;
        IF in_left ->> 'native' = 'true' THEN
            RETURN format('((%s) IS %sNULL)', in_left #>> '{field,expr}', CASE WHEN in_operator = '<>' THEN 'NOT ' ELSE '' END);
        END IF;
        RETURN format('(coalesce((%s),0) %s 0)', in_left ->> 'rank', in_operator);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements_text(in_left -> 'allowed') a WHERE (in_right -> 'allowed') ? a)
       AND in_left -> 'allowed' <> '[]'::jsonb AND in_right -> 'allowed' <> '[]'::jsonb THEN
        RAISE EXCEPTION 'Incompatible field comparison';
    END IF;
    -- Native single-family values already have SQL NULL semantics. A rank CASE
    -- hides equality/ranges from the planner and defeats managed field indexes.
    IF in_left ->> 'native' = 'true' AND in_right ->> 'native' = 'true'
       AND in_left -> 'allowed' = in_right -> 'allowed' THEN
        family := in_left #>> '{allowed,0}';
        IF family = 's' AND in_left ? 'uuid' AND in_right ? 'uuid' THEN family := 'uuid'; END IF;
        RETURN format('((%s) %s (%s))', in_left ->> family, in_operator, in_right ->> family);
    END IF;
    FOREACH family IN ARRAY families LOOP
        IF in_left ? family AND in_right ? family THEN
            lhs := in_left ->> family; rhs := in_right ->> family;
            IF family = 's' AND in_left ? 'uuid' AND in_right ? 'uuid' THEN
                lhs := in_left ->> 'uuid'; rhs := in_right ->> 'uuid';
            END IF;
            branches := branches || format(' WHEN %s THEN ((%s) %s (%s))', array_position(families, family), lhs, in_operator, rhs);
        END IF;
    END LOOP;
    RETURN format('CASE WHEN (%1$s) IS NULL OR (%2$s) IS NULL THEN NULL WHEN (%1$s) <> (%2$s) THEN (%1$s) %3$s (%2$s) ELSE CASE (%1$s) WHEN 0 THEN 0 %3$s 0 %4$s ELSE false END END',
        in_left ->> 'rank', in_right ->> 'rank', in_operator, branches);
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION a_list_filled(in_value jsonb) RETURNS text AS $$
BEGIN
    RETURN format('CASE (%s) WHEN 1 THEN true WHEN 2 THEN (%s) <> 0 WHEN 3 THEN (%s) <> timestamp %L WHEN 4 THEN btrim(%s) <> %L WHEN 5 THEN (%s)::text !~ %L ELSE false END',
        in_value ->> 'rank', coalesce(in_value ->> 'n', 'NULL::numeric'), coalesce(in_value ->> 't', 'NULL::timestamp'),
        '0001-01-01 00:00:00', coalesce(in_value ->> 's', 'NULL::text'),
        CASE WHEN in_value ? 'uuid' THEN '00000000-0000-0000-0000-000000000000' ELSE '' END, coalesce(in_value ->> 'r', 'NULL::uuid'),
        '^00000000-0000-0000-0000-00000000[0-9a-f]{4}$');
END;
$$ LANGUAGE plpgsql;

-- Translate list-filter LIKE wildcards into a literal-safe pattern. Slash is
-- the fixed escape character in this API; regex operators in ordinary text are
-- always quoted. Character classes/ranges and their negation retain their role.
CREATE OR REPLACE FUNCTION a_list_like(in_text text, in_pattern text) RETURNS boolean AS $$
DECLARE
    expression text := '';
    i integer := 1;
    character text;
    in_class boolean := false;
    class_start boolean := false;
    escaped boolean;
BEGIN
    WHILE i <= char_length(in_pattern) LOOP
        character := substr(in_pattern, i, 1); escaped := false;
        IF character = '/' THEN
            i := i + 1;
            IF i > char_length(in_pattern) THEN RAISE EXCEPTION 'LIKE pattern ends with an escape'; END IF;
            character := substr(in_pattern, i, 1); escaped := true;
        END IF;
        IF in_class THEN
            IF character = ']' AND NOT escaped THEN
                IF class_start THEN RAISE EXCEPTION 'LIKE character class is empty'; END IF;
                in_class := false; expression := expression || ']';
            ELSIF character = '^' AND class_start AND NOT escaped THEN
                expression := expression || '^'; class_start := false;
            ELSE
                expression := expression || CASE WHEN character IN ('[', ']', '^', E'\\') OR escaped AND character = '-'
                    THEN E'\\' ELSE '' END || character;
                class_start := false;
            END IF;
        ELSIF character = '[' AND NOT escaped THEN
            in_class := true; class_start := true; expression := expression || '[';
        ELSIF character = '%' AND NOT escaped THEN expression := expression || '.*';
        ELSIF character = '_' AND NOT escaped THEN expression := expression || '.';
        ELSE
            expression := expression || CASE WHEN strpos(E'.^$*+?()[]{}|\\', character) > 0 THEN E'\\' ELSE '' END || character;
        END IF;
        i := i + 1;
    END LOOP;
    IF in_class THEN RAISE EXCEPTION 'LIKE character class is not closed'; END IF;
    RETURN in_text ~ ('^(?:' || expression || ')$');
END;
$$ LANGUAGE plpgsql IMMUTABLE STRICT;

CREATE OR REPLACE PROCEDURE a_list_filter_item(
    in_context jsonb, in_item jsonb, INOUT io_plan jsonb, OUT out_sql text
) AS $$
DECLARE
    comparison integer;
    field jsonb;
    lhs jsonb;
    rhs jsonb;
    right_value jsonb := in_item -> '9';
    member jsonb;
    members text[] := '{}';
    operator text;
    hierarchy name;
BEGIN
    PERFORM a_list_object(in_item, ARRAY['1','2','3','4','5','6','7','8','9']);
    IF in_item ? '4' AND in_item -> '4' NOT IN ('false'::jsonb, 'true'::jsonb) THEN RAISE EXCEPTION 'Filter use must be Boolean'; END IF;
    IF in_item -> '4' IS DISTINCT FROM 'true'::jsonb THEN out_sql := NULL; RETURN; END IF;
    IF in_item -> '2' IS NOT NULL AND in_item -> '2' <> 'null'::jsonb THEN
        PERFORM a_list_enum(in_item -> '2', -1185, ARRAY[0,3]);
    END IF;
    comparison := a_list_enum(in_item -> '1', -1186, ARRAY[1,2,3,4,6,7,8,9,10,11,13,14,15,16,17,18,19,20]);
    PERFORM a_list_object(in_item -> '8', ARRAY['1','2','3']);
    CALL a_list_resolve_path(in_context, a_list_settings_field_path(in_item -> '8'), io_plan, field);
    lhs := a_list_value(field);
    IF comparison IN (6,13) THEN
        IF right_value IS NOT NULL AND right_value <> '{}'::jsonb THEN RAISE EXCEPTION 'Filled comparison has no right operand'; END IF;
        out_sql := a_list_filled(lhs);
        IF comparison = 13 THEN out_sql := 'NOT (' || out_sql || ')'; END IF;
        RETURN;
    END IF;
    PERFORM a_list_object(right_value, ARRAY['1','2','3']);
    IF (SELECT count(*) FROM jsonb_object_keys(right_value)) <> 1 THEN RAISE EXCEPTION 'Filter right value needs one alternative'; END IF;
    IF comparison IN (3,10) THEN
        IF NOT right_value ? '1' OR right_value->'1'->>0 IS DISTINCT FROM '0' THEN
            RAISE EXCEPTION 'Hierarchy comparison requires a reference value';
        END IF;
        rhs := a_list_literal(lhs,right_value->'1');
        SELECT t.type_name INTO STRICT hierarchy FROM a_type_map t WHERE
            t.id=a_www_persistent_type_id((right_value->'1'->>1)::uuid) AND t.t_typ='t'
            AND (in_context->>'site')::uuid=ANY(t.sites)
            AND EXISTS(SELECT FROM a_type_field_map p WHERE p.owner_id=t.id AND p.field_id='-6');
        -- Both the selected root and each child are read by the admitted query role.
        out_sql := format('(%s %s IN (WITH RECURSIVE family(ref) AS (SELECT x."ref$"::uuid FROM %I.%I x WHERE x."ref$"=%s
            UNION SELECT c."ref$"::uuid FROM %I.%I c JOIN family f ON c."parent$"=f.ref) SELECT ref FROM family))',
            lhs->>'r',CASE WHEN comparison=10 THEN 'NOT' ELSE '' END,current_schema(),hierarchy,rhs->>'r',current_schema(),hierarchy);
        RETURN;
    END IF;
    IF comparison IN (4,11) THEN
        IF jsonb_typeof(right_value -> '3') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'IN requires a typed value list'; END IF;
        IF jsonb_array_length(right_value -> '3') > 256 THEN RAISE EXCEPTION 'IN list exceeds 256 values'; END IF;
        FOR member IN SELECT value FROM jsonb_array_elements(right_value -> '3') LOOP
            rhs := a_list_literal(lhs, member);
            members := members || a_list_compare(lhs, rhs, '=');
        END LOOP;
        out_sql := coalesce(nullif(array_to_string(members, ' OR '), ''), 'false');
        out_sql := '(' || out_sql || ')';
        IF comparison = 11 THEN out_sql := 'NOT ' || out_sql; END IF;
        RETURN;
    END IF;
    IF right_value ? '2' THEN
        PERFORM a_list_object(right_value -> '2', ARRAY['1','2','3']);
        CALL a_list_resolve_path(in_context, a_list_settings_field_path(right_value -> '2'), io_plan, field);
        rhs := a_list_value(field);
    ELSIF right_value ? '1' THEN
        rhs := a_list_literal(CASE WHEN comparison IN (9,14,15,17,18,20) THEN lhs || '{"text_pattern":true}' ELSE lhs END, right_value -> '1');
    ELSE RAISE EXCEPTION 'This comparison requires a scalar value or field'; END IF;
    IF comparison IN (9,14,15,17,18,20) THEN
        IF lhs -> 'allowed' <> '["s"]'::jsonb OR rhs -> 'allowed' <> '["s"]'::jsonb THEN
            RAISE EXCEPTION 'Text matching requires string fields/values';
        END IF;
        out_sql := CASE
            WHEN comparison IN (9,14) THEN format('(%s ^@ %s)', lhs ->> 's', rhs ->> 's')
            WHEN comparison IN (17,20) THEN format('strpos(%s, %s) > 0', lhs ->> 's', rhs ->> 's')
            ELSE format('%I.a_list_like(%s, %s)', current_schema(), lhs ->> 's', rhs ->> 's') END;
        IF comparison IN (14,15,17) THEN out_sql := 'NOT (' || out_sql || ')'; END IF;
    ELSE
        operator := CASE comparison WHEN 1 THEN '>' WHEN 2 THEN '>=' WHEN 7 THEN '<' WHEN 8 THEN '<='
                    WHEN 16 THEN '<>' WHEN 19 THEN '=' END;
        out_sql := a_list_compare(lhs, rhs, operator);
    END IF;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE PROCEDURE a_list_compile_filter(
    in_context jsonb, in_filter jsonb, INOUT io_plan jsonb, OUT out_sql text
) AS $$
DECLARE
    items jsonb := coalesce(in_filter -> '5', '[]');
    item jsonb;
    node jsonb;
    expressions text[] := '{}';
    parents integer[] := '{}';
    group_kinds integer[] := '{}';
    enabled boolean[] := '{}';
    depths integer[] := '{}';
    parent integer;
    kind integer;
    expression text;
    i integer;
BEGIN
    PERFORM a_list_object(in_filter, ARRAY['1','2','3','5']);
    IF jsonb_typeof(items) <> 'array' OR jsonb_array_length(items) > 256 THEN RAISE EXCEPTION 'Filter needs at most 256 nodes'; END IF;
    FOR i IN 1..jsonb_array_length(items) LOOP
        item := items -> (i - 1);
        PERFORM a_list_object(item, ARRAY['1','2','-17']);
        IF (item ? '1') = (item ? '2') THEN RAISE EXCEPTION 'Filter node needs one item/group alternative'; END IF;
        parent := 0;
        IF item -> '-17' IS NOT NULL AND item -> '-17' <> 'null'::jsonb THEN
            IF jsonb_typeof(item -> '-17') <> 'number' OR (item ->> '-17') !~ '^[1-9][0-9]{0,2}$' THEN RAISE EXCEPTION 'Invalid filter parent'; END IF;
            parent := (item ->> '-17')::integer;
            IF parent >= i OR group_kinds[parent] = 0 THEN RAISE EXCEPTION 'Filter parent must be a preceding group'; END IF;
        END IF;
        parents[i] := parent;
        depths[i] := CASE WHEN parent = 0 THEN 1 ELSE depths[parent] + 1 END;
        IF depths[i] > 16 THEN RAISE EXCEPTION 'Filter nesting exceeds 16 levels'; END IF;
        node := coalesce(item -> '1', item -> '2');
        IF node ? '4' AND node -> '4' NOT IN ('false'::jsonb, 'true'::jsonb) THEN RAISE EXCEPTION 'Filter use must be Boolean'; END IF;
        enabled[i] := node -> '4' = 'true'::jsonb AND (parent = 0 OR enabled[parent]);
        group_kinds[i] := 0;
        IF item ? '2' THEN
            PERFORM a_list_object(node, ARRAY['1','2','3','4','5','6','7']);
            IF node ? '4' AND node -> '4' NOT IN ('false'::jsonb, 'true'::jsonb) THEN RAISE EXCEPTION 'Group use must be Boolean'; END IF;
            group_kinds[i] := a_list_enum(node -> '1', -1187, ARRAY[1,2,3]);
            IF node -> '2' IS NOT NULL AND node -> '2' <> 'null'::jsonb THEN
                PERFORM a_list_enum(node -> '2', -1185, ARRAY[0,3]);
            END IF;
            expressions[i] := NULL;
        ELSE
            CALL a_list_filter_item(in_context, CASE WHEN enabled[i] THEN node ELSE node || '{"4":false}'::jsonb END, io_plan, expression);
            expressions[i] := expression;
        END IF;
    END LOOP;
    out_sql := NULL;
    FOR i IN REVERSE jsonb_array_length(items)..1 LOOP
        IF NOT coalesce(enabled[i], false) OR expressions[i] IS NULL THEN CONTINUE; END IF;
        expression := '(' || expressions[i] || ')';
        IF group_kinds[i] = 3 THEN expression := 'NOT ' || expression; END IF;
        parent := parents[i];
        IF parent = 0 THEN out_sql := concat_ws(' AND ', out_sql, expression);
        ELSE expressions[parent] := concat_ws(CASE WHEN group_kinds[parent] = 2 THEN ' OR ' ELSE ' AND ' END, expressions[parent], expression); END IF;
    END LOOP;
    out_sql := coalesce(out_sql, 'true');
END;
$$ LANGUAGE plpgsql;

-- Build a bounded flat window. All row/anchor/count reads execute together under
-- a_execute_rls_list_query; this compiler itself only validates and builds SQL.
DROP FUNCTION IF EXISTS a_list_window_query_expanded(
    jsonb, text, text, text, text, text, text, text, jsonb, boolean, text, boolean
) CASCADE;
DROP FUNCTION IF EXISTS a_list_window_query_expanded(
    jsonb, text, text, text, text, text, text, text, jsonb, boolean, text, boolean, text, text, text
);
CREATE OR REPLACE FUNCTION a_list_window_query_expanded(
    in_window jsonb, in_from text, in_filter text,
    in_ref text, in_key text, in_valid text, in_data text, in_source text,
    in_order_terms jsonb, in_unique_ref boolean, in_retained_predicate text,
    in_reuse_source boolean DEFAULT false,
    in_base_payload_sql text DEFAULT NULL,
    in_page_data_sql text DEFAULT NULL,
    in_page_source_sql text DEFAULT NULL,
    in_report_sums text DEFAULT NULL,
    in_report_ctes text DEFAULT NULL
) RETURNS text AS $$
DECLARE
    mode integer;
    page_size integer;
    before_size integer := 0;
    position_value integer := 0;
    fallback_start_sql text;
    fallback_selected_sql text;
    anchor jsonb;
    start_sql text;
    end_sql text;
    term jsonb;
    term_index integer := 0;
    term_name text;
    projection_sql text := CASE WHEN in_retained_predicate = 'false' THEN '' ELSE format(', (%s) AS __retain', in_retained_predicate) END;
    page_order_sql text := '';
    forward_sql text := '';
    reverse_sql text := '';
    equality_sql text := 'true';
    preceding_sql text := 'false';
    following_sql text := 'false';
    left_sql text;
    right_sql text;
    ascending boolean;
    nulls_first boolean;
    anchor_sql text;
    native_anchor_sql text := '';
    anchor_inclusion_sql text := 'b.ref_value = a.ref_value';
    stats_sql text;
    selected_sql text;
    retained_sql text;
    native_key_join_sql text := '';
    payload_projection_sql text;
    page_sql text;
    base_from_sql text := in_from;
    reference_lookup jsonb;
    reference_ctes_sql text := '';
    reference_projection_sql text := '';
    reference_forward_sql text := '';
    reference_reverse_sql text := '';
    reference_portions_sql text := '';
    reference_source_sql text;
    reference_select_sql text;
    reference_predicate_sql text;
    reference_prefix_equal_sql text;
    reference_prefix_before_sql text;
    reference_prefix_after_sql text;
    reference_guard_sql text;
    reference_position_sql text;
    reference_budget integer;
    reference_backwards boolean;
    reference_part integer;
    native_scalar_seek boolean := false;
    native_scalar_ascending boolean;
    native_scalar_part integer;
    native_scalar_budget integer;
    native_scalar_backwards boolean;
    native_scalar_predicate text;
    native_scalar_order text;
    native_scalar_bounds text;
    native_scalar_portion text;
    native_scalar_portions text := '';
    scalar_position_sql text;
    report_stats_sql text := '';
    report_result_sql text := '';
BEGIN
    -- Only compiler-generated expressions over the admitted projection reach here.
    -- Group windows count headers or siblings, so their report covers the shared
    -- qualifying source instead of those headers. Flat windows reuse the count scan.
    IF in_report_ctes IS NOT NULL THEN
        report_result_sql := ', ''report'', (SELECT totals FROM __report_totals)';
    ELSIF in_report_sums IS NOT NULL THEN
        -- The caller supplies a complete JSON array expression, including wide aggregates.
        report_stats_sql := format(', %s AS report_sums', in_report_sums);
        report_result_sql := ', ''report'', jsonb_build_array(total, report_sums)';
    END IF;
    PERFORM a_list_object(in_window, ARRAY['1','2','3','4','5']);
    mode := a_list_enum(in_window -> '1', -1430, ARRAY[1,2,3,4,5,6]);
    IF jsonb_typeof(in_window -> '4') IS DISTINCT FROM 'number'
       OR (in_window ->> '4') !~ '^[0-9]+$' THEN
        RAISE EXCEPTION 'Window size must be an integer';
    END IF;
    page_size := (in_window ->> '4')::integer;
    IF page_size < 1 OR page_size > 1000 THEN RAISE EXCEPTION 'Window size must be between 1 and 1000'; END IF;
    IF in_window ? '3' THEN
        IF mode NOT IN (3,6) OR jsonb_typeof(in_window -> '3') IS DISTINCT FROM 'number'
            OR (in_window ->> '3') !~ '^[0-9]+$' THEN RAISE EXCEPTION 'Invalid window position'; END IF;
        position_value := (in_window ->> '3')::integer;
    END IF;
    IF in_window ? '5' THEN
        IF mode <> 3 OR jsonb_typeof(in_window -> '5') IS DISTINCT FROM 'number'
            OR (in_window ->> '5') !~ '^[0-9]+$' THEN RAISE EXCEPTION 'Invalid window before budget'; END IF;
        before_size := (in_window ->> '5')::integer;
        IF before_size >= page_size THEN RAISE EXCEPTION 'Around window must include its anchor'; END IF;
    END IF;
    IF mode IN (3,4,5) THEN
        IF (jsonb_typeof(in_window -> '2') IN ('string', 'number', 'boolean', 'array')) IS DISTINCT FROM true
            THEN RAISE EXCEPTION 'Window anchor must be a row key'; END IF;
        anchor := in_window -> '2';
    ELSIF in_window ? '2' THEN
        RAISE EXCEPTION 'This window mode does not accept an anchor';
    END IF;
    start_sql := CASE mode
        WHEN 1 THEN '0'
        WHEN 2 THEN format('greatest(0, total - %s)', page_size)
        WHEN 3 THEN format('greatest(0, anchor_position - %s)', before_size)
        WHEN 4 THEN format('greatest(0, anchor_position - %s)', page_size)
        WHEN 5 THEN 'anchor_position + 1'
        WHEN 6 THEN format('least(%s, greatest(0, total - %s))', position_value, page_size)
    END;
    end_sql := CASE mode
        WHEN 3 THEN format('least(total, anchor_position + %s)', page_size - before_size)
        WHEN 4 THEN 'anchor_position'
        ELSE format('least(total, (%s) + %s)', start_sql, page_size)
    END;

    -- Reuse the compiler's scalar-family ranks, normalized text/presentation
    -- expressions and final identity tie-breaker. Never compare client values.
    IF jsonb_typeof(in_order_terms) IS DISTINCT FROM 'array' OR jsonb_array_length(in_order_terms) = 0 THEN
        RAISE EXCEPTION 'Window requires a compiled total order';
    END IF;
    -- A single native reference order followed by the complete standard key
    -- admits a bounded top-K read per identity. Captions are not stored on the
    -- source table, so its FK index cannot satisfy a global presentation sort.
    IF in_report_sums IS NULL AND in_unique_ref AND jsonb_array_length(in_order_terms) >= 3
       AND jsonb_typeof(in_order_terms #> '{0,reference_lookup}') = 'object'
       AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(in_order_terms) WITH ORDINALITY t(value,ordinality)
           WHERE ordinality > 2 AND value ->> 'slot' IS DISTINCT FROM 'key') THEN
        reference_lookup := in_order_terms #> '{0,reference_lookup}';
        reference_ctes_sql := format('__reference_identities AS MATERIALIZED (
            SELECT (%1$s) AS value, count(*) AS total, coalesce(bool_and(%7$s), true) AS valid
            FROM %2$s WHERE %3$s GROUP BY (%1$s) LIMIT 257
        ), __reference_enabled AS MATERIALIZED (
            SELECT count(*) <= 256 AS enabled FROM __reference_identities
        ), __reference_orders AS MATERIALIZED (
            SELECT __reference_identity.value, __reference_identity.total, __reference_identity.valid,
                (%4$s) AS __o0, (%5$s) AS __o1
            FROM __reference_identities AS __reference_identity %6$s
            WHERE (SELECT enabled FROM __reference_enabled)
        ), ', reference_lookup ->> 'ref', in_from, in_filter,
            reference_lookup ->> 'rank', reference_lookup ->> 'caption', reference_lookup ->> 'joins', in_valid);
        -- A NULL reference has both NULL rank and NULL presentation. Ordinary
        -- equality therefore preserves it without a non-hashable null-safe join.
        base_from_sql := in_from || format(' LEFT JOIN __reference_orders AS __reference_order
            ON __reference_order.value = (%s)', reference_lookup ->> 'ref');
        reference_projection_sql := CASE WHEN in_retained_predicate = 'false' THEN '' ELSE format(', (%s) AS __retain', in_retained_predicate) END;
    END IF;
    FOR term IN SELECT value FROM jsonb_array_elements(in_order_terms) LOOP
        IF term ->> 'direction' NOT IN (' ASC', ' ASC NULLS FIRST', ' DESC NULLS LAST')
            OR nullif(term ->> 'expr', '') IS NULL THEN RAISE EXCEPTION 'Invalid compiled window order'; END IF;
        term_name := '__o' || term_index;
        ascending := term ->> 'direction' IN (' ASC', ' ASC NULLS FIRST');
        nulls_first := term ->> 'direction' = ' ASC NULLS FIRST';
        projection_sql := projection_sql || format(', (%s) AS %I',
            CASE WHEN reference_lookup IS NOT NULL AND term_index = 1 THEN
                format('CASE WHEN (SELECT enabled FROM __reference_enabled)
                    THEN __reference_order.__o1 ELSE (%s) END', term ->> 'expr')
                ELSE term ->> 'expr' END, term_name);
        IF reference_lookup IS NOT NULL THEN
            reference_projection_sql := reference_projection_sql || format(', (%s) AS %I',
                CASE WHEN term_index < 2 THEN format('__reference_order.%I', term_name)
                    ELSE term ->> 'expr' END, term_name);
            IF term_index >= 2 AND term ->> 'redundant_rank' IS DISTINCT FROM 'true' THEN
                reference_forward_sql := concat_ws(', ', nullif(reference_forward_sql, ''),
                    format('%I%s', term_name, term ->> 'direction'));
                reference_reverse_sql := concat_ws(', ', nullif(reference_reverse_sql, ''), format('%I%s', term_name,
                    CASE WHEN ascending THEN ' DESC' ELSE ' ASC' END || CASE WHEN nulls_first THEN ' NULLS LAST' ELSE ' NULLS FIRST' END));
            END IF;
        END IF;
        -- Only the trusted compiler's complete standard-source key is marked
        -- with this slot. Custom/group keys retain their JSON identity path.
        IF in_unique_ref AND term ->> 'slot' = 'key' THEN
            native_key_join_sql := concat_ws(' AND ', nullif(native_key_join_sql, ''),
                format('(%s) = __selected.%I', term ->> 'expr', term_name));
            IF term ->> 'native_type' = 'uuid' AND jsonb_typeof(anchor) = 'string' THEN
                native_anchor_sql := format(' AND %I = %L::uuid', term_name, anchor #>> '{}');
                anchor_inclusion_sql := format('b.%1$I = a.%1$I', term_name);
            END IF;
        END IF;
        page_order_sql := page_order_sql || format(', __selected.%I', term_name);
        IF term ->> 'redundant_rank' IS DISTINCT FROM 'true' THEN
            forward_sql := concat_ws(', ', nullif(forward_sql, ''), format('%I%s', term_name, term ->> 'direction'));
            reverse_sql := concat_ws(', ', nullif(reverse_sql, ''), format('%I%s', term_name,
                CASE WHEN ascending THEN ' DESC' ELSE ' ASC' END || CASE WHEN nulls_first THEN ' NULLS LAST' ELSE ' NULLS FIRST' END));
        END IF;
        left_sql := format('b.%I', term_name);
        right_sql := format('a.%I', term_name);
        preceding_sql := preceding_sql || format(' OR (%s AND ((%s IS %sNULL AND %s IS %sNULL) OR (%s %s %s)))',
            equality_sql, left_sql, CASE WHEN nulls_first THEN '' ELSE 'NOT ' END,
            right_sql, CASE WHEN nulls_first THEN 'NOT ' ELSE '' END,
            left_sql, CASE WHEN ascending THEN '<' ELSE '>' END, right_sql);
        following_sql := following_sql || format(' OR (%s AND ((%s IS %sNULL AND %s IS %sNULL) OR (%s %s %s)))',
            equality_sql, left_sql, CASE WHEN nulls_first THEN 'NOT ' ELSE '' END,
            right_sql, CASE WHEN nulls_first THEN '' ELSE 'NOT ' END,
            left_sql, CASE WHEN ascending THEN '>' ELSE '<' END, right_sql);
        equality_sql := equality_sql || format(' AND %s IS NOT DISTINCT FROM %s', left_sql, right_sql);
        term_index := term_index + 1;
        IF reference_lookup IS NOT NULL AND term_index = 2 THEN
            reference_prefix_equal_sql := replace(equality_sql, 'b.__o', '__reference_order.__o');
            reference_prefix_before_sql := '(' || replace(preceding_sql, 'b.__o', '__reference_order.__o') || ')';
            reference_prefix_after_sql := '(' || replace(following_sql, 'b.__o', '__reference_order.__o') || ')';
        END IF;
    END LOOP;
    preceding_sql := '(' || preceding_sql || ')';
    following_sql := '(' || following_sql || ')';
    IF jsonb_array_length(in_order_terms) = 1 AND native_anchor_sql <> '' THEN
        -- The compiler marks only the nonnullable physical UUID primary key.
        -- Plain native bounds expose its seek range without nullable-slot ORs.
        preceding_sql := format('(b.__o0 %s a.__o0)', CASE WHEN (in_order_terms -> 0 ->> 'direction') IN (' ASC', ' ASC NULLS FIRST') THEN '<' ELSE '>' END);
        following_sql := format('(b.__o0 %s a.__o0)', CASE WHEN (in_order_terms -> 0 ->> 'direction') IN (' ASC', ' ASC NULLS FIRST') THEN '>' ELSE '<' END);
    END IF;
    -- The source compiler alone marks a standard scalar UUID identity. Keep the
    -- exact JSON guard, but expose its native PK equality to the planner.
    anchor_sql := format('SELECT * FROM __base WHERE ref_value = %L::jsonb%s LIMIT 1', anchor::text, native_anchor_sql);
    -- A trusted single native scalar has one nullable family rank, its value,
    -- and a nonnullable physical UUID tie. Split nullable seek branches instead
    -- of leaving the complete OR predicate as a filter over an ordered index.
    native_scalar_seek := in_unique_ref AND jsonb_array_length(in_order_terms) = 3
        AND in_order_terms #>> '{0,slot}' = 'rank'
        AND in_order_terms #>> '{0,value,native}' = 'true'
        AND in_order_terms #> '{0,value,allowed}' IN ('["b"]'::jsonb,'["n"]'::jsonb,'["t"]'::jsonb,'["s"]'::jsonb)
        AND in_order_terms #>> '{1,slot}' = in_order_terms #>> '{0,value,allowed,0}'
        AND in_order_terms #>> '{1,direction}' = in_order_terms #>> '{0,direction}'
        AND in_order_terms #>> '{2,slot}' = 'key'
        AND in_order_terms #>> '{2,native_type}' = 'uuid'
        AND in_order_terms #>> '{2,direction}' = ' ASC';
    stats_sql := format('SELECT count(*)::integer AS total, coalesce(bool_and(b.key_valid), true) AS valid,
        %s AS duplicated, %s AS anchor_position %s FROM __base AS b %s',
        CASE WHEN in_unique_ref THEN 'false' ELSE
            'count(*) <> count(DISTINCT b.ref_value) + CASE WHEN bool_or(b.ref_value IS NULL) THEN 1 ELSE 0 END' END,
        CASE WHEN mode IN (3,4,5) THEN format('CASE WHEN EXISTS (SELECT 1 FROM __anchor)
            THEN count(*) FILTER (WHERE %s) ELSE NULL::bigint END', preceding_sql) ELSE 'NULL::bigint' END,
        report_stats_sql, CASE WHEN mode IN (3,4,5) THEN 'LEFT JOIN __anchor AS a ON true' ELSE '' END);
    IF (jsonb_array_length(in_order_terms) = 1 AND native_anchor_sql <> '' OR native_scalar_seek)
        AND mode IN (3,4,5) THEN
        -- A scalar anchor InitPlan avoids joining the one-row CTE to every row
        -- of the exact count scan and leaves that scan eligible for parallelism.
        scalar_position_sql := preceding_sql;
        FOR term_index IN REVERSE jsonb_array_length(in_order_terms)-1..0 LOOP
            scalar_position_sql := replace(scalar_position_sql, format('a.__o%s',term_index),
                format('(SELECT __o%s FROM __anchor)',term_index));
        END LOOP;
        stats_sql := format('SELECT count(*)::integer AS total, coalesce(bool_and(b.key_valid), true) AS valid,
            false AS duplicated, CASE WHEN EXISTS (SELECT 1 FROM __anchor)
                THEN count(*) FILTER (WHERE %s) ELSE NULL::bigint END AS anchor_position %s FROM __base b',
            scalar_position_sql, report_stats_sql);
    END IF;
    IF reference_lookup IS NOT NULL THEN
        -- The dictionary scan already counted and validated every qualifying
        -- source row. Exact anchor positions add whole preceding caption groups
        -- and count native keys only in groups sharing the anchor's caption.
        reference_position_sql := 'NULL::bigint';
        IF mode IN (3,4,5) THEN
            reference_position_sql := format('CASE WHEN EXISTS (SELECT 1 FROM __anchor) THEN
                coalesce(sum(CASE WHEN %1$s THEN __reference_order.total
                    WHEN %2$s THEN (SELECT count(*) FROM (
                        SELECT %3$s AS ref_value %4$s FROM %5$s WHERE %6$s
                        AND ((%7$s) = __reference_order.value OR
                            __reference_order.value IS NULL AND (%7$s) IS NULL)
                    ) b WHERE %8$s) ELSE 0 END), 0) ELSE NULL::numeric END::bigint',
                reference_prefix_before_sql, reference_prefix_equal_sql, in_ref,
                reference_projection_sql, in_from, in_filter, reference_lookup ->> 'ref', preceding_sql);
        END IF;
        stats_sql := format('(SELECT fallback.* FROM (%1$s) fallback
            WHERE NOT (SELECT enabled FROM __reference_enabled)) UNION ALL
            (SELECT coalesce(sum(__reference_order.total), 0)::integer AS total,
                coalesce(bool_and(__reference_order.valid), true) AS valid,
                false AS duplicated, %2$s AS anchor_position
            FROM __reference_orders AS __reference_order %3$s
            HAVING (SELECT enabled FROM __reference_enabled))', stats_sql, reference_position_sql,
            CASE WHEN mode IN (3,4,5) THEN 'LEFT JOIN __anchor a ON true' ELSE '' END);
    END IF;

    -- Standard sources select narrow keys, then join their native complete key
    -- through the physical primary-key index. A JSON identity join scans the
    -- complete table and a wide pre-LIMIT payload serializes every sort candidate.
    -- Sources without that identity proof carry their payload with the selected
    -- row; counts prune it from __base. Position retains its clamped OFFSET.
    IF mode IN (1,2,6) THEN
        selected_sql := format('SELECT b.* FROM __base AS b ORDER BY %s LIMIT %s OFFSET %s',
            CASE WHEN mode = 2 THEN reverse_sql ELSE forward_sql END, page_size,
            CASE WHEN mode = 6 THEN '(SELECT start_position FROM __bounds)' ELSE '0' END);
        -- Keep the constant inner LIMIT for the bounded index plan. The outer
        -- exact bound stops a streaming scan after the known final match instead
        -- of looking through the rest of the table for an impossible extra row.
        selected_sql := format('SELECT portion.* FROM (%s) portion
            LIMIT (SELECT least(%s, greatest(0, total - start_position)) FROM __bounds)',
            selected_sql, page_size);
    ELSE
        selected_sql := format('SELECT b.* FROM __base AS b WHERE %s ORDER BY %s LIMIT %s',
            CASE WHEN mode = 4 THEN preceding_sql ELSE following_sql END,
            CASE WHEN mode = 4 THEN reverse_sql ELSE forward_sql END, page_size);
        IF mode = 3 THEN
            selected_sql := format('(SELECT b.* FROM __base AS b WHERE %s
                ORDER BY %s LIMIT %s) UNION ALL
                (SELECT b.* FROM __base AS b WHERE %s
                ORDER BY %s LIMIT %s)', preceding_sql, reverse_sql, before_size,
                CASE WHEN jsonb_array_length(in_order_terms) = 1 AND native_anchor_sql <> '' THEN
                    -- The trusted nonnullable UUID key has one inclusive native
                    -- bound. An OR with equality can hide it from index seek.
                    format('(b.__o0 %s a.__o0)', CASE WHEN
                        (in_order_terms -> 0 ->> 'direction') IN (' ASC', ' ASC NULLS FIRST') THEN '>=' ELSE '<=' END)
                ELSE '(' || following_sql || ' OR ' || anchor_inclusion_sql || ')' END,
                forward_sql, page_size - before_size);
        END IF;
        -- The anchor drives the bounded scans: apply the seek predicate before
        -- sorting/LIMIT, and do no page scan at all when the anchor is absent.
        selected_sql := format('SELECT portion.* FROM __anchor AS a CROSS JOIN LATERAL (%s) AS portion', selected_sql);
    END IF;
    IF native_scalar_seek AND mode IN (3,4,5) THEN
        native_scalar_ascending := in_order_terms #>> '{0,direction}' = ' ASC NULLS FIRST';
        FOR native_scalar_part IN 1..CASE WHEN mode = 3 THEN 2 ELSE 1 END LOOP
            native_scalar_budget := CASE WHEN mode = 3 AND native_scalar_part = 1 THEN before_size
                WHEN mode = 3 THEN page_size-before_size ELSE page_size END;
            native_scalar_backwards := mode = 4 OR mode = 3 AND native_scalar_part = 1;
            native_scalar_order := CASE WHEN native_scalar_backwards THEN reverse_sql ELSE forward_sql END;
            native_scalar_bounds := CASE WHEN native_scalar_backwards = native_scalar_ascending THEN '<=' ELSE '>=' END;
            -- Both values in the first branch are non-NULL. Comparing rank
            -- expressions here distorts selectivity and can force a bitmap scan
            -- plus sort. A descending value still has an ascending UUID tie.
            native_scalar_predicate := CASE WHEN native_scalar_ascending THEN
                format('(b.__o1, b.__o2) %s (a.__o1, a.__o2)',
                    CASE WHEN native_scalar_backwards THEN '<' WHEN mode = 3 THEN '>=' ELSE '>' END)
                ELSE format('b.__o1 %s a.__o1 AND (b.__o1 <> a.__o1 OR b.__o2 %s a.__o2)',
                    native_scalar_bounds,
                    CASE WHEN native_scalar_backwards THEN '<' WHEN mode = 3 THEN '>=' ELSE '>' END)
                END;
            native_scalar_portion := format(
                '(SELECT b.* FROM __base b WHERE a.__o0 IS NOT NULL AND b.__o1 IS NOT NULL
                    AND %1$s ORDER BY %2$s LIMIT %3$s)
                UNION ALL (SELECT b.* FROM __base b WHERE a.__o0 IS NULL
                    AND b.__o1 IS NULL AND b.__o2 %4$s a.__o2
                    ORDER BY %2$s LIMIT %3$s)
                UNION ALL (SELECT b.* FROM __base b WHERE %5$s ORDER BY %2$s LIMIT %3$s)',
                native_scalar_predicate,native_scalar_order,native_scalar_budget,
                CASE WHEN native_scalar_backwards THEN '<' WHEN mode = 3 THEN '>=' ELSE '>' END,
                CASE WHEN native_scalar_backwards = native_scalar_ascending THEN
                    'a.__o0 IS NOT NULL AND b.__o1 IS NULL'
                    ELSE 'a.__o0 IS NULL AND b.__o1 IS NOT NULL' END);
            native_scalar_portion := format('SELECT portion.* FROM (%s) portion ORDER BY %s LIMIT %s',
                native_scalar_portion,native_scalar_order,native_scalar_budget);
            native_scalar_portions := concat_ws(' UNION ALL ',nullif(native_scalar_portions,''),
                '('||native_scalar_portion||')');
        END LOOP;
        selected_sql := format('SELECT portion.* FROM __anchor a CROSS JOIN LATERAL (%s) portion',native_scalar_portions);
    END IF;
    IF reference_lookup IS NOT NULL AND (mode <> 6 OR position_value = 0) THEN
        FOR reference_part IN 1..CASE WHEN mode = 3 THEN 2 ELSE 1 END LOOP
            reference_budget := CASE WHEN mode = 3 AND reference_part = 1 THEN before_size
                WHEN mode = 3 THEN page_size - before_size ELSE page_size END;
            reference_backwards := mode IN (2,4) OR mode = 3 AND reference_part = 1;
            reference_predicate_sql := CASE WHEN mode = 4 OR mode = 3 AND reference_part = 1 THEN preceding_sql
                WHEN mode = 5 THEN following_sql
                WHEN mode = 3 THEN '(' || following_sql || ' OR ' || anchor_inclusion_sql || ')' ELSE 'true' END;
            -- Exactly one null/non-null branch can run for this identity. Each
            -- applies the seek and native FK condition before its indexed LIMIT.
            reference_source_sql := format('(SELECT b.* FROM (
                SELECT %1$s AS ref_value, %2$s AS key_valid %3$s FROM %4$s
                WHERE %5$s AND (%6$s) = __reference_order.value
            ) b WHERE __reference_order.value IS NOT NULL AND %7$s ORDER BY %8$s LIMIT %9$s)
            UNION ALL (SELECT b.* FROM (
                SELECT %1$s AS ref_value, %2$s AS key_valid %3$s FROM %4$s
                WHERE %5$s AND (%6$s) IS NULL
            ) b WHERE __reference_order.value IS NULL AND %7$s ORDER BY %8$s LIMIT %9$s)',
                in_ref, in_valid, reference_projection_sql, in_from, in_filter,
                reference_lookup ->> 'ref', reference_predicate_sql,
                CASE WHEN reference_backwards THEN reference_reverse_sql ELSE reference_forward_sql END, reference_budget);
            reference_select_sql := format('SELECT portion.* FROM __reference_orders AS __reference_order
                CROSS JOIN LATERAL (%s) AS portion', reference_source_sql);
            IF mode IN (3,4,5) THEN
                reference_guard_sql := '(' || CASE WHEN reference_backwards THEN reference_prefix_before_sql
                    ELSE reference_prefix_after_sql END || ' OR (' || reference_prefix_equal_sql || '))';
                reference_select_sql := reference_select_sql || ' WHERE ' || reference_guard_sql;
            END IF;
            reference_select_sql := reference_select_sql || format(' ORDER BY %s LIMIT %s',
                CASE WHEN reference_backwards THEN reverse_sql ELSE forward_sql END, reference_budget);
            IF mode IN (3,4,5) THEN
                reference_select_sql := format('SELECT portion.* FROM __anchor AS a
                    CROSS JOIN LATERAL (%s) AS portion', reference_select_sql);
            END IF;
            reference_portions_sql := concat_ws(' UNION ALL ', nullif(reference_portions_sql, ''),
                '(' || reference_select_sql || ')');
        END LOOP;
        selected_sql := format('(SELECT fallback.* FROM (%s) AS fallback
            WHERE NOT (SELECT enabled FROM __reference_enabled)) UNION ALL (%s)',
            selected_sql, reference_portions_sql);
    END IF;
    IF mode = 3 AND in_window ? '3' THEN
        -- The optional existing position slot is an explicit unavailable-anchor
        -- fallback. Its page, count and anchor decision share one RLS snapshot.
        fallback_start_sql := format('least(%s, greatest(0, total - %s))', position_value, page_size);
        fallback_selected_sql := format('SELECT b.* FROM __base b ORDER BY %s LIMIT %s
            OFFSET (SELECT start_position FROM __bounds)', forward_sql, page_size);
        selected_sql := format('(%s) UNION ALL (SELECT portion.* FROM (%s) portion
            WHERE NOT EXISTS (SELECT 1 FROM __anchor)
            LIMIT (SELECT least(%s, greatest(0, total - start_position)) FROM __bounds))',
            selected_sql, fallback_selected_sql, page_size);
    END IF;
    retained_sql := CASE WHEN in_retained_predicate = 'false' THEN
        'SELECT NULL::jsonb AS ref_value, 0::bigint AS retained_position WHERE false'
        ELSE format('SELECT ranked.* FROM (
            SELECT b.ref_value, b.__retain,
                row_number() OVER (ORDER BY %s) - 1 AS retained_position FROM __base b
        ) ranked WHERE __retain
            AND NOT EXISTS (SELECT 1 FROM __selected s WHERE s.ref_value = ranked.ref_value)',
            forward_sql) END;
    payload_projection_sql := CASE WHEN native_key_join_sql <> '' THEN coalesce(in_base_payload_sql, '')
        WHEN in_page_data_sql IS NOT NULL THEN
            format(', %s AS key_value%s%s', in_key, coalesce(in_base_payload_sql, ''),
                CASE WHEN in_page_source_sql IS NULL THEN format(', %s AS source_value', in_source) ELSE '' END)
        ELSE format(', %s AS key_value, %s AS data_value, %s AS source_value%s', in_key, in_data, in_source, in_base_payload_sql) END;
    page_sql := CASE WHEN native_key_join_sql <> '' THEN format(
        'SELECT %s AS key_value, __selected.key_valid %s, %s AS data_value, %s AS source_value
        FROM %s JOIN __selected ON %s WHERE %s AND (SELECT valid AND NOT duplicated FROM __bounds)',
        in_key, page_order_sql, in_data, in_source, in_from, native_key_join_sql, in_filter)
        WHEN in_page_data_sql IS NOT NULL THEN format(
            'SELECT __selected.key_value, __selected.key_valid %s, %s AS data_value, %s AS source_value
            FROM __selected WHERE (SELECT valid AND NOT duplicated FROM __bounds)',
            page_order_sql, in_page_data_sql, coalesce(in_page_source_sql, '__selected.source_value'))
        ELSE format('SELECT __selected.key_value, __selected.key_valid %s,
            __selected.data_value, __selected.source_value
            FROM __selected WHERE (SELECT valid AND NOT duplicated FROM __bounds)', page_order_sql) END;
    RETURN format($window$
        WITH %21$s __base AS %20$s (
            SELECT %1$s AS ref_value, %2$s AS key_valid %3$s %18$s
            FROM %4$s WHERE %5$s
        ), __anchor AS MATERIALIZED (%6$s), __stats AS (%7$s), __bounds AS MATERIALIZED (
            SELECT *, CASE WHEN %8$s AND anchor_position IS NULL THEN %22$s ELSE %9$s END AS start_position,
                CASE WHEN %8$s AND anchor_position IS NULL THEN %23$s ELSE %10$s END AS end_position
            FROM __stats
        ), __selected AS MATERIALIZED (%11$s), __retained AS MATERIALIZED (%17$s), __page AS MATERIALIZED (
            %19$s
        )
        SELECT (SELECT count(*)::integer FROM __page),
            jsonb_build_object('rows', coalesce((SELECT jsonb_agg(jsonb_build_object(
                'key', key_value, 'key_valid', key_valid, 'data', data_value, 'source', source_value)
                ORDER BY %16$s) FROM __page), '[]'::jsonb),
                'retained', coalesce((SELECT jsonb_agg(jsonb_build_object(
                    'key', ref_value, 'position', retained_position) ORDER BY retained_position) FROM __retained), '[]'::jsonb),
                'window', jsonb_build_object('1', start_position, '2', total - end_position,
                    '3', anchor_position IS NOT NULL, '4', coalesce(anchor_position, -1)),
                'invalid', NOT valid, 'duplicated', duplicated %24$s)
        FROM __bounds
    $window$, in_ref, in_valid, projection_sql, base_from_sql, in_filter, anchor_sql, stats_sql,
        CASE WHEN mode IN (3,4,5) THEN 'true' ELSE 'false' END, start_sql, end_sql, selected_sql,
        in_key, page_order_sql, in_data, in_source, forward_sql, retained_sql,
        payload_projection_sql, page_sql,
        CASE WHEN in_reuse_source THEN 'MATERIALIZED' ELSE 'NOT MATERIALIZED' END, coalesce(in_report_ctes, '') || reference_ctes_sql,
        coalesce(fallback_start_sql, '0'), CASE WHEN fallback_start_sql IS NULL THEN '0'
            ELSE format('least(total, (%s) + %s)', fallback_start_sql, page_size) END, report_result_sql);
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION a_list_window_query(
    in_window jsonb, in_from text, in_filter text,
    in_ref text, in_key text, in_valid text, in_data text, in_source text,
    in_order_terms jsonb, in_unique_ref boolean
) RETURNS text AS $$
BEGIN
    RETURN a_list_window_query_expanded(in_window, in_from, in_filter, in_ref, in_key,
        in_valid, in_data, in_source, in_order_terms, in_unique_ref, 'false');
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE PROCEDURE a_list_compile_order(
    in_context jsonb, in_order jsonb, INOUT io_plan jsonb, OUT out_sql text
) AS $$
DECLARE
    items jsonb := coalesce(in_order -> '5', '[]');
    item jsonb;
    node jsonb;
    field jsonb;
    value_plan jsonb;
    presentation_field jsonb;
    direction text;
    family text;
    term text;
    seen text[] := '{}';
    reference_plan jsonb;
    reference_field jsonb;
    reference_value jsonb;
    reference_lookup jsonb;
    redundant_rank boolean;
BEGIN
    PERFORM a_list_object(in_order, ARRAY['1','2','3','5']);
    IF jsonb_typeof(items) <> 'array' OR jsonb_array_length(items) > 32 THEN RAISE EXCEPTION 'Order needs at most 32 fields'; END IF;
    out_sql := '';
    io_plan := jsonb_set(io_plan, '{order_terms}', '[]'::jsonb);
    FOR item IN SELECT value FROM jsonb_array_elements(items) LOOP
        PERFORM a_list_object(item, ARRAY['1','2']);
        IF (SELECT count(*) FROM jsonb_object_keys(item)) <> 1 THEN RAISE EXCEPTION 'Order node needs one alternative'; END IF;
        IF item ? '2' THEN
            PERFORM a_list_object(item -> '2', ARRAY['1']);
            IF item -> '2' -> '1' NOT IN ('false'::jsonb,'true'::jsonb) THEN RAISE EXCEPTION 'Auto order use must be Boolean'; END IF;
            -- The stable final key already supplies flat-list Auto order.
            CONTINUE;
        END IF;
        node := item -> '1';
        PERFORM a_list_object(node, ARRAY['1','2','3','4']);
        IF node ? '2' AND node -> '2' NOT IN ('false'::jsonb, 'true'::jsonb) THEN RAISE EXCEPTION 'Order use must be Boolean'; END IF;
        IF node -> '2' IS DISTINCT FROM 'true'::jsonb THEN CONTINUE; END IF;
        direction := CASE a_list_enum(node -> '1', -1188, ARRAY[1,2]) WHEN 1 THEN ' ASC NULLS FIRST' ELSE ' DESC NULLS LAST' END;
        PERFORM a_list_object(node -> '4', ARRAY['1','2','3']);
        IF a_list_settings_field_path(node -> '4')::text = ANY(seen) THEN RAISE EXCEPTION 'Duplicate order path'; END IF;
        seen := seen || a_list_settings_field_path(node -> '4')::text;
        CALL a_list_resolve_path(in_context, a_list_settings_field_path(node -> '4'), io_plan, field);
        value_plan := a_list_value(field);
        reference_lookup := NULL;
        IF jsonb_array_length(io_plan -> 'order_terms') = 0
           AND value_plan ->> 'native' = 'true' AND value_plan -> 'allowed' = '["r"]'::jsonb
           AND NOT (in_context ->> 'custom')::boolean
           AND jsonb_array_length(node -> '4' -> '1') = 1
           AND EXISTS (
               SELECT 1 FROM pg_index index_spec
               JOIN pg_class index_relation ON index_relation.oid = index_spec.indexrelid
               JOIN pg_am index_method ON index_method.oid = index_relation.relam AND index_method.amname = 'btree'
               JOIN pg_attribute reference_attribute ON reference_attribute.attrelid = index_spec.indrelid
                   AND reference_attribute.attname = field ->> 'name'
               JOIN pg_attribute key_attribute ON key_attribute.attrelid = index_spec.indrelid
                   AND key_attribute.attname = in_context ->> 'ref_field'
               WHERE index_spec.indrelid = (in_context ->> 'v_source_relation_oid')::oid
                   AND index_spec.indisvalid AND index_spec.indisready AND index_spec.indpred IS NULL
                   AND index_spec.indnkeyatts >= 2 AND index_spec.indkey[0] = reference_attribute.attnum
                   AND index_spec.indkey[1] = key_attribute.attnum AND (index_spec.indoption[1] & 1) = 0
           ) THEN
            -- Avoid per-identity scans when the native FK/complete scalar-key
            -- portion has no compatible physical index. Joined/custom paths keep
            -- the general plan even when the referenced table has its own index.
            reference_plan := '{"joins":"","paths":{},"join_keys":{}}'::jsonb;
            CALL a_list_reference_path(in_context, field || jsonb_build_object('expr', '__reference_identity.value'),
                '[-18]'::jsonb, reference_plan, reference_field);
            reference_value := a_list_value(field || jsonb_build_object('expr', '__reference_identity.value'));
            reference_lookup := jsonb_build_object('ref', value_plan ->> 'r',
                'rank', reference_value ->> 'rank', 'caption', a_list_text_expr(reference_field ->> 'expr'),
                'joins', reference_plan ->> 'joins');
        END IF;
        -- Keep rank slots for anchors and window predicates. For one native
        -- scalar, NULL ordering on its value already partitions the same rows.
        -- A joined reference caption can be NULL even for a non-NULL identity.
        redundant_rank := value_plan ->> 'native' = 'true' AND NOT (value_plan ? 'r');
        io_plan := jsonb_set(io_plan, '{order_terms}', (io_plan -> 'order_terms') || jsonb_build_array(
            jsonb_build_object('path', a_list_settings_field_path(node -> '4'), 'value', value_plan,
                'expr', value_plan ->> 'rank', 'direction', direction, 'slot', 'rank',
                'reference_lookup', reference_lookup, 'redundant_rank', redundant_rank)));
        IF NOT redundant_rank THEN
            out_sql := concat_ws(', ', nullif(out_sql, ''), '(' || (value_plan ->> 'rank') || ')' || direction);
        END IF;
        FOREACH family IN ARRAY ARRAY['b','n','t','s','r'] LOOP
            IF NOT value_plan ? family THEN CONTINUE; END IF;
            term := value_plan ->> family;
            IF family = 's' AND value_plan ? 'uuid' THEN term := value_plan ->> 'uuid'; END IF;
            IF family = 'r' THEN
                CALL a_list_reference_path(in_context, field, '[-18]'::jsonb, io_plan, presentation_field);
                term := a_list_text_expr(presentation_field ->> 'expr');
            END IF;
            out_sql := concat_ws(', ', nullif(out_sql, ''), '(' || term || ')' || direction);
            io_plan := jsonb_set(io_plan, '{order_terms}', (io_plan -> 'order_terms') || jsonb_build_array(
                jsonb_build_object('path', a_list_settings_field_path(node -> '4'), 'expr', term, 'direction', direction, 'slot', family)));
        END LOOP;
    END LOOP;
END;
$$ LANGUAGE plpgsql;
