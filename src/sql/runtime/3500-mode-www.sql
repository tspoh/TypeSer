-- Install the web request handlers for the published configuration.
DROP FUNCTION IF EXISTS a_www_protocol_field_id CASCADE;
CREATE FUNCTION a_www_protocol_field_id(in_name text) RETURNS text AS
$$
BEGIN
    CASE in_name
        WHEN 'view.request.view' THEN RETURN '1';
        WHEN 'view.request.columns' THEN RETURN '2';
        WHEN 'view.request.filter' THEN RETURN '3';
        WHEN 'view.request.order' THEN RETURN '4';
        WHEN 'view.response.data' THEN RETURN '1';
        WHEN 'view.response.refs' THEN RETURN '2';
        WHEN 'object.request.ref' THEN RETURN '1';
        WHEN 'object.request.type' THEN RETURN '1';
        WHEN 'object.request.data' THEN RETURN '2';
        WHEN 'object.request.views' THEN RETURN '3';
        WHEN 'object.request.creation_key' THEN RETURN '4';
        WHEN 'object.request.characteristics' THEN RETURN '5';
        WHEN 'object.request.params' THEN RETURN '6';
        WHEN 'object.request.document_write_mode' THEN RETURN '7';
        WHEN 'object.response.data' THEN RETURN '1';
        WHEN 'object.response.refs' THEN RETURN '2';
        WHEN 'object.response.capabilities' THEN RETURN '4';
        WHEN 'object.response.views' THEN RETURN '2';
        WHEN 'object.response.characteristics' THEN RETURN '3';
        WHEN 'standard.ref' THEN RETURN '-1';
        WHEN 'standard.description' THEN RETURN '-2';
        WHEN 'standard.version' THEN RETURN '-16';
        WHEN 'dynamic_view.main_table' THEN RETURN '1';
        WHEN 'standard.presentation' THEN RETURN '-18';
        WHEN 'dynamic_view.custom_query' THEN RETURN '2';
        WHEN 'dynamic_view.query_text' THEN RETURN '3';
        WHEN 'dynamic_view.auto_fill_available_fields' THEN RETURN '4';
        WHEN 'dynamic_view.fields' THEN RETURN '5';
        WHEN 'dynamic_view.data_parameters' THEN RETURN '7';
        WHEN 'dynamic_view.parameters' THEN RETURN '8';
        WHEN 'dynamic_view.key_type' THEN RETURN '9';
        WHEN 'dynamic_view.key_fields' THEN RETURN '10';
        WHEN 'dynamic_view.settings' THEN RETURN '11';
        WHEN 'dynamic_view.dynamic_data_read' THEN RETURN '12';
        WHEN 'dynamic_view.get_invisible_field_presentations' THEN RETURN '13';
        WHEN 'dynamic_view.auto_save_user_settings' THEN RETURN '14';
        WHEN 'schema_data_set_fields.field' THEN RETURN '1';
        WHEN 'schema_data_set_field.field' THEN RETURN '1';
        WHEN 'schema_data_set_field.value_type' THEN RETURN '4';
        WHEN 'schema_data_set_field.source_type' THEN RETURN '14';
        WHEN 'schema_data_set_field.source_field' THEN RETURN '15';
        WHEN 'schema_data_set_field.value_role' THEN RETURN '16';
        ELSE RAISE EXCEPTION 'Unknown WWW protocol field: %', in_name;
    END CASE;
END;
$$ LANGUAGE plpgsql IMMUTABLE;

DROP FUNCTION IF EXISTS a_www_type_suffix_from_code CASCADE;
CREATE FUNCTION a_www_type_suffix_from_code(in_code integer) RETURNS text AS
$$ SELECT lpad(to_hex(in_code & 65535), 4, '0') $$ LANGUAGE sql IMMUTABLE STRICT;

DROP FUNCTION IF EXISTS a_www_uuid_type_suffix CASCADE;
CREATE FUNCTION a_www_uuid_type_suffix(in_ref uuid) RETURNS text AS
$$ SELECT right(replace(in_ref::text, '-', ''), 4) $$ LANGUAGE sql IMMUTABLE STRICT;

DROP FUNCTION IF EXISTS a_www_physical_type_id CASCADE;
CREATE FUNCTION a_www_physical_type_id(in_kind text, in_suffix text) RETURNS text AS
$$
BEGIN
    IF in_kind NOT IN ('1', '2') OR in_suffix !~ '^[0-9a-f]{4}$' THEN
        RAISE EXCEPTION 'Invalid physical type id parts. kind=%, suffix=%', in_kind, in_suffix;
    END IF;
    RETURN in_kind || in_suffix;
END;
$$ LANGUAGE plpgsql IMMUTABLE STRICT;

DROP FUNCTION IF EXISTS a_www_persistent_type_id CASCADE;
CREATE FUNCTION a_www_persistent_type_id(in_ref uuid) RETURNS text AS
$$ SELECT a_www_physical_type_id('1', a_www_uuid_type_suffix(in_ref)) $$ LANGUAGE sql IMMUTABLE STRICT;

DROP FUNCTION IF EXISTS a_www_auto_view_main_type_suffix CASCADE;
CREATE FUNCTION a_www_auto_view_main_type_suffix(in_ref uuid) RETURNS text AS
$$
DECLARE
    v_hex text := replace(in_ref::text, '-', '');
BEGIN
    IF left(v_hex, 24) <> repeat('0', 24) THEN RETURN NULL; END IF;
    RETURN substring(v_hex from 25 for 4);
END;
$$ LANGUAGE plpgsql IMMUTABLE STRICT;

DROP FUNCTION IF EXISTS a_www_field_name CASCADE;
CREATE FUNCTION a_www_field_name(in_owner_id text, in_field_id text) RETURNS text AS
$$
DECLARE
    v_field_name text;
BEGIN
    SELECT f.field_name
      INTO v_field_name
      FROM a_type_field_map f
     WHERE f.owner_id = in_owner_id
       AND f.field_id = in_field_id;
    RETURN v_field_name;
END;
$$ LANGUAGE plpgsql STABLE;

DROP FUNCTION IF EXISTS a_www_json_is_default CASCADE;
CREATE FUNCTION a_www_json_is_default(in_value jsonb) RETURNS boolean AS
$$
DECLARE
    v_text text;
    v_item jsonb;
BEGIN
    IF in_value IS NULL OR jsonb_typeof(in_value) = 'null' THEN RETURN true; END IF;
    IF in_value IN ('false'::jsonb, '0'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb) THEN RETURN true; END IF;
    IF jsonb_typeof(in_value) = 'object' THEN
        FOR v_item IN SELECT value FROM jsonb_each(in_value)
        LOOP
            IF NOT a_www_json_is_default(v_item) THEN RETURN false; END IF;
        END LOOP;
        RETURN true;
    END IF;
    IF jsonb_typeof(in_value) <> 'string' THEN RETURN false; END IF;
    v_text := replace(in_value #>> '{}', '-', '');
    RETURN v_text ~ '^0{28}[0-9a-f]{4}$';
END;
$$ LANGUAGE plpgsql IMMUTABLE;

DROP FUNCTION IF EXISTS a_www_positional_to_id_json CASCADE;
CREATE FUNCTION a_www_positional_to_id_json(
    in_type_id text,
    in_value jsonb,
    in_ref_first boolean DEFAULT false
) RETURNS jsonb AS
$$
DECLARE
    r_type record;
    r_field record;
    v_index integer := 0;
    v_value jsonb;
    v_result jsonb := '{}'::jsonb;
BEGIN
    IF in_value IS NULL OR jsonb_typeof(in_value) = 'null' THEN RETURN NULL; END IF;

    SELECT tm.typ INTO r_type FROM a_type_map tm WHERE tm.id = in_type_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'WWW output type metadata is unavailable: %', in_type_id; END IF;
    IF r_type.typ = 'md_scalar_ref_union' THEN RETURN in_value; END IF;
    IF jsonb_typeof(in_value) <> 'array' THEN
        RAISE EXCEPTION 'WWW positional object must be an array. type_id=%, value=%', in_type_id, in_value;
    END IF;

    FOR r_field IN
        SELECT f.field_id, f.field_name, f.field_typ, f.field_type_id,
               f.field_type_t_typ, f.field_type_typ
          FROM a_type_field_map f
         WHERE f.owner_id = in_type_id
         ORDER BY CASE WHEN in_ref_first AND f.field_name = 'ref$' THEN 0 ELSE 1 END,
                  CASE WHEN in_ref_first AND f.field_name = 'ref$' THEN NULL ELSE f.field_id END DESC
    LOOP
        v_value := in_value -> v_index;
        IF r_field.field_name <> 'predefined_name$' THEN
            v_result := v_result || jsonb_build_object(r_field.field_id, COALESCE(v_value, 'null'::jsonb));
        END IF;
        v_index := v_index + 1;
    END LOOP;

    IF jsonb_array_length(in_value) <> v_index THEN
        RAISE EXCEPTION 'WWW positional object length does not match metadata. type_id=%, expected=%, actual=%',
            in_type_id, v_index, jsonb_array_length(in_value);
    END IF;
    RETURN v_result;
END;
$$ LANGUAGE plpgsql STABLE;

DROP FUNCTION IF EXISTS a_www_id_to_positional_json CASCADE;
CREATE FUNCTION a_www_id_to_positional_json(
    in_type_id text,
    in_value jsonb,
    in_ref_first boolean DEFAULT false,
    in_for_save boolean DEFAULT false,
    in_ref_token jsonb DEFAULT NULL
) RETURNS jsonb AS
$$
DECLARE
    r_type record;
    r_field record;
    v_value jsonb;
    v_result jsonb := '[]'::jsonb;
    v_input_field_id text;
BEGIN
    IF in_value IS NULL OR jsonb_typeof(in_value) = 'null' THEN RETURN NULL; END IF;

    SELECT tm.typ INTO r_type FROM a_type_map tm WHERE tm.id = in_type_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'WWW input type metadata is unavailable: %', in_type_id; END IF;
    IF r_type.typ = 'md_scalar_ref_union' THEN RETURN in_value; END IF;
    IF jsonb_typeof(in_value) <> 'object' THEN
        RAISE EXCEPTION 'WWW ID-mode object must be an object. type_id=%, value=%', in_type_id, in_value;
    END IF;

    FOR v_input_field_id IN SELECT key FROM jsonb_object_keys(in_value) AS input_fields(key)
    LOOP
        IF v_input_field_id !~ '^-?[1-9][0-9]*$' OR NOT EXISTS (
            SELECT 1
              FROM a_type_field_map f
             WHERE f.owner_id = in_type_id
               AND f.field_id = v_input_field_id
               AND (NOT in_for_save OR f.field_name <> 'predefined_name$')
        ) THEN
            RAISE EXCEPTION 'Unknown or malformed WWW input field id. type_id=%, field_id=%', in_type_id, v_input_field_id;
        END IF;
    END LOOP;

    FOR r_field IN
        SELECT f.field_id, f.field_name, f.field_typ, f.field_type_id,
               f.field_type_t_typ, f.field_type_typ
          FROM a_type_field_map f
         WHERE f.owner_id = in_type_id
           AND (NOT in_for_save OR f.field_name <> 'predefined_name$')
         ORDER BY CASE WHEN in_ref_first AND f.field_name = 'ref$' THEN 0 ELSE 1 END,
                  CASE WHEN in_ref_first AND f.field_name = 'ref$' THEN NULL ELSE f.field_id END DESC
    LOOP
        IF in_ref_first AND r_field.field_name = 'ref$' THEN
            v_value := in_ref_token;
        ELSIF in_for_save AND r_field.field_name = 'version$' AND NOT in_value ? r_field.field_id THEN
            v_value := '0'::jsonb;
        ELSE
            v_value := COALESCE(in_value -> r_field.field_id, 'null'::jsonb);
        END IF;

        IF v_value IS NOT NULL AND jsonb_typeof(v_value) <> 'null' THEN
            IF r_field.field_typ = 't' AND r_field.field_type_t_typ IN ('c', 'r', 's')
               AND jsonb_typeof(v_value) <> 'array'
            THEN
                RAISE EXCEPTION 'WWW composite collection must be an array of field-ID objects. type_id=%, field_id=%',
                    in_type_id, r_field.field_id;
            ELSIF r_field.field_typ <> 't' AND r_field.field_type_t_typ IN ('c', 'r', 's')
               AND jsonb_typeof(v_value) <> 'object'
            THEN
                RAISE EXCEPTION 'WWW composite value must be a field-ID object. type_id=%, field_id=%',
                    in_type_id, r_field.field_id;
            END IF;
        END IF;
        v_result := v_result || jsonb_build_array(COALESCE(v_value, 'null'::jsonb));
    END LOOP;
    RETURN v_result;
END;
$$ LANGUAGE plpgsql STABLE;

DROP FUNCTION IF EXISTS a_execute_rls_list_query(text, uuid, text) CASCADE;
DROP FUNCTION IF EXISTS a_execute_rls_list_query(text, uuid, text, jsonb) CASCADE;
DO $grant$ BEGIN EXECUTE format('GRANT CREATE ON SCHEMA %I TO r1_runtime', current_schema()); END; $grant$;
CREATE FUNCTION a_execute_rls_list_query(
    in_sql text,
    in_target_ref uuid,
    in_schema text,
    in_values jsonb,
    OUT row_count integer,
    OUT rows jsonb
) RETURNS record AS
$$
BEGIN
    IF in_schema !~ '^[a-z][a-z0-9_]*$' THEN
        RAISE EXCEPTION 'Invalid RLS list schema: %', in_schema;
    END IF;
    PERFORM pg_catalog.set_config(
        'search_path',
        pg_catalog.format('%I, pg_temp', in_schema),
        true
    );
    EXECUTE in_sql INTO row_count, rows USING in_target_ref, in_values;
END;
$$ LANGUAGE plpgsql
   SECURITY DEFINER
   SET search_path = pg_catalog, pg_temp;
ALTER FUNCTION a_execute_rls_list_query(text, uuid, text, jsonb) OWNER TO r1_runtime;
REVOKE ALL ON FUNCTION a_execute_rls_list_query(text, uuid, text, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION a_execute_rls_list_query(text, uuid, text, jsonb) TO CURRENT_USER;

CREATE FUNCTION a_execute_rls_list_query(
    in_sql text,
    in_target_ref uuid,
    in_schema text,
    OUT row_count integer,
    OUT rows jsonb
) RETURNS record AS
$$
BEGIN
    IF in_schema !~ '^[a-z][a-z0-9_]*$' THEN
        RAISE EXCEPTION 'Invalid RLS list schema: %', in_schema;
    END IF;
    PERFORM pg_catalog.set_config(
        'search_path',
        pg_catalog.format('%I, pg_temp', in_schema),
        true
    );
    EXECUTE in_sql INTO row_count, rows USING in_target_ref;
END;
$$ LANGUAGE plpgsql
   SECURITY DEFINER
   SET search_path = pg_catalog, pg_temp;
ALTER FUNCTION a_execute_rls_list_query(text, uuid, text) OWNER TO r1_runtime;
DO $grant$ BEGIN EXECUTE format('REVOKE CREATE ON SCHEMA %I FROM r1_runtime', current_schema()); END; $grant$;
REVOKE ALL ON FUNCTION a_execute_rls_list_query(text, uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION a_execute_rls_list_query(text, uuid, text) TO CURRENT_USER;

DROP PROCEDURE IF EXISTS a_call_www_view_query CASCADE;

DROP FUNCTION IF EXISTS a_www_ref_data CASCADE;
CREATE FUNCTION a_www_ref_data(in_ref uuid) RETURNS jsonb AS
$$
DECLARE
    v_type_id text := a_www_persistent_type_id(in_ref);
    v_table_name text;
    v_ref_field_name text;
    v_ref_field_id text := a_www_protocol_field_id('standard.ref');
    v_version_field_name text;
    v_version_field_id text := a_www_protocol_field_id('standard.version');
    v_presentation_args text[] := ARRAY[quote_literal(v_ref_field_id), '$1::text'];
    r_field record;
    v_result jsonb;
BEGIN
    SELECT tm.type_name INTO v_table_name
      FROM a_type_map tm
     WHERE tm.id = v_type_id AND tm.pg_object_kind = 'table';
    SELECT fm.field_name INTO v_ref_field_name
      FROM a_type_field_map fm
     WHERE fm.owner_id = v_type_id AND fm.field_id = a_www_protocol_field_id('standard.ref');
    SELECT fm.field_name INTO v_version_field_name
      FROM a_type_field_map fm
     WHERE fm.owner_id = v_type_id AND fm.field_id = v_version_field_id;
    IF v_table_name IS NULL OR v_ref_field_name IS NULL OR v_version_field_name IS NULL THEN
        RAISE EXCEPTION 'Reference presentation metadata is unavailable for %', in_ref;
    END IF;
    v_presentation_args := v_presentation_args ||
        ARRAY[quote_literal(v_version_field_id), format('to_jsonb((r).%I)', v_version_field_name)];
    FOR r_field IN
        SELECT fm.field_id, fm.field_name
          FROM a_type_field_map fm
         WHERE fm.owner_id = v_type_id
           AND fm.field_id NOT IN (v_ref_field_id, v_version_field_id)
           AND (
               fm.included_in_representation = true OR
               fm.field_id = '-7' AND EXISTS (SELECT FROM a_type_field_map scoped WHERE scoped.owner_id=v_type_id
                   AND scoped.use_for IN ('for_folder','for_item') AND scoped.included_in_representation) OR
               fm.included_in_representation IS NULL AND (
                   fm.owner_typ IN ('md_catalog','md_exchange_plan') AND fm.field_name = 'description$' OR
                   fm.owner_typ = 'md_document' AND fm.field_name IN ('code$', 'date$')
               )
           )
         ORDER BY fm.attnum
    LOOP
        v_presentation_args := v_presentation_args ||
            ARRAY[quote_literal(r_field.field_id), format('to_jsonb((r).%I)', r_field.field_name)];
    END LOOP;
    EXECUTE format('SELECT %s FROM %I AS r WHERE (r).%I = $1::uuid',
        a_conf_json_projection(v_presentation_args, true), v_table_name, v_ref_field_name)
    INTO v_result USING in_ref;
    IF v_result IS NULL THEN v_result := jsonb_build_object(v_ref_field_id, in_ref::text); END IF;
    RETURN v_result;
END;
$$ LANGUAGE plpgsql STABLE STRICT;

DROP FUNCTION IF EXISTS a_www_object_reference_values(text, jsonb, boolean) CASCADE;
CREATE FUNCTION a_www_object_reference_values(
    in_type_id text,
    in_value jsonb,
    in_skip_own_ref boolean DEFAULT false
) RETURNS SETOF uuid AS
$$
DECLARE
    r_field record;
    v_type_typ a_type_typ;
    v_value jsonb;
    v_values jsonb;
    v_child jsonb;
    v_raw_type_id text;
BEGIN
    IF in_value IS NULL OR jsonb_typeof(in_value) = 'null' THEN RETURN; END IF;

    SELECT tm.typ INTO v_type_typ
      FROM a_type_map tm
     WHERE tm.id = in_type_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'WWW reference source type metadata is unavailable: %', in_type_id;
    END IF;

    IF v_type_typ = 'md_scalar_ref_union' THEN
        IF jsonb_typeof(in_value) <> 'array' OR jsonb_array_length(in_value) <> 2 THEN
            RAISE EXCEPTION 'WWW scalar/reference union must be [tag, value]. type_id=%, value=%', in_type_id, in_value;
        END IF;
        IF in_value -> 0 = '0'::jsonb
           AND jsonb_typeof(in_value -> 1) = 'string'
           AND NOT a_www_json_is_default(in_value -> 1)
        THEN
            RETURN NEXT (in_value ->> 1)::uuid;
        END IF;
        RETURN;
    END IF;

    IF jsonb_typeof(in_value) <> 'object' THEN
        RAISE EXCEPTION 'WWW reference source must be an ID-mode object. type_id=%, value=%', in_type_id, in_value;
    END IF;

    FOR r_field IN
        SELECT f.field_id, f.field_name, f.field_typ, f.field_type_id, f.field_type_t_typ, f.field_type_typ
          FROM a_type_field_map f
         WHERE f.owner_id = in_type_id
           AND in_value ? f.field_id
         ORDER BY f.field_id
    LOOP
        IF in_skip_own_ref AND r_field.field_name = 'ref$' THEN CONTINUE; END IF;
        v_value := in_value -> r_field.field_id;
        IF v_value IS NULL OR jsonb_typeof(v_value) = 'null' THEN CONTINUE; END IF;

        IF r_field.field_typ = 't' THEN
            IF jsonb_typeof(v_value) <> 'array' THEN
                RAISE EXCEPTION 'WWW reference collection must be an array. type_id=%, field_id=%', in_type_id, r_field.field_id;
            END IF;
            v_values := v_value;
        ELSE
            v_values := jsonb_build_array(v_value);
        END IF;

        FOR v_child IN SELECT value FROM jsonb_array_elements(v_values)
        LOOP
            -- Empty reference/list members keep their position in data, but
            -- do not require a presentation. Non-null values remain strict.
            IF v_child IS NULL OR jsonb_typeof(v_child) = 'null' THEN CONTINUE; END IF;
            IF r_field.field_type_t_typ = 'f' THEN
                IF jsonb_typeof(v_child) <> 'string' THEN
                    RAISE EXCEPTION 'WWW persistent reference must be a UUID string. type_id=%, field_id=%', in_type_id, r_field.field_id;
                END IF;
                IF NOT a_www_json_is_default(v_child) THEN RETURN NEXT (v_child #>> '{}')::uuid; END IF;
            ELSIF r_field.field_type_t_typ = 'u' THEN
                IF r_field.field_type_typ = 'md_ref_union' AND jsonb_typeof(v_child) = 'string'
                   AND NOT a_www_json_is_default(v_child) THEN
                    RETURN NEXT (v_child #>> '{}')::uuid;
                ELSIF jsonb_typeof(v_child) = 'array' AND jsonb_array_length(v_child) = 2
                   AND v_child -> 0 = '0'::jsonb AND jsonb_typeof(v_child -> 1) = 'string'
                   AND NOT a_www_json_is_default(v_child -> 1)
                THEN
                    RETURN NEXT (v_child ->> 1)::uuid;
                END IF;
            ELSIF r_field.field_type_t_typ IN ('c', 't', 'r', 's') THEN
                v_raw_type_id := CASE WHEN r_field.field_type_t_typ = 's'
                    THEN a_www_physical_type_id('2', right(r_field.field_type_id, 4))
                    ELSE r_field.field_type_id
                END;
                RETURN QUERY SELECT nested.ref_value
                  FROM a_www_object_reference_values(v_raw_type_id, v_child, false) AS nested(ref_value);
            END IF;
        END LOOP;
    END LOOP;
END;
$$ LANGUAGE plpgsql STABLE;

DROP FUNCTION IF EXISTS a_www_typed_reference_values(text, jsonb, boolean) CASCADE;
CREATE FUNCTION a_www_typed_reference_values(
    in_type_id text,
    in_value jsonb,
    in_collection boolean DEFAULT false
) RETURNS SETOF uuid AS
$$
DECLARE
    r_type record;
    v_child jsonb;
    v_raw_type_id text;
BEGIN
    IF in_value IS NULL OR jsonb_typeof(in_value) = 'null' THEN RETURN; END IF;
    IF in_collection THEN
        IF jsonb_typeof(in_value) <> 'array' THEN
            RAISE EXCEPTION 'WWW typed reference collection must be an array. type_id=%', in_type_id;
        END IF;
        FOR v_child IN SELECT value FROM jsonb_array_elements(in_value)
        LOOP
            RETURN QUERY SELECT nested.ref_value
              FROM a_www_typed_reference_values(in_type_id, v_child, false) AS nested(ref_value);
        END LOOP;
        RETURN;
    END IF;

    SELECT tm.t_typ, tm.typ
      INTO r_type
      FROM a_type_map tm
     WHERE tm.id = in_type_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'WWW typed reference metadata is unavailable: %', in_type_id;
    END IF;

    IF r_type.t_typ = 'f' THEN
        IF jsonb_typeof(in_value) <> 'string' THEN
            RAISE EXCEPTION 'WWW typed persistent value must be a UUID string. type_id=%', in_type_id;
        END IF;
        IF NOT a_www_json_is_default(in_value) THEN RETURN NEXT (in_value #>> '{}')::uuid; END IF;
        RETURN;
    END IF;
    IF r_type.t_typ = 'u' THEN
        IF r_type.typ = 'md_ref_union' AND jsonb_typeof(in_value) = 'string'
           AND NOT a_www_json_is_default(in_value) THEN
            RETURN NEXT (in_value #>> '{}')::uuid;
        ELSIF jsonb_typeof(in_value) = 'array' AND jsonb_array_length(in_value) = 2
           AND in_value -> 0 = '0'::jsonb AND jsonb_typeof(in_value -> 1) = 'string'
           AND NOT a_www_json_is_default(in_value -> 1)
        THEN
            RETURN NEXT (in_value ->> 1)::uuid;
        END IF;
        RETURN;
    END IF;
    IF r_type.t_typ IN ('c', 'r', 's') THEN
        v_raw_type_id := CASE WHEN r_type.t_typ = 's'
            THEN a_www_physical_type_id('2', right(in_type_id, 4))
            ELSE in_type_id
        END;
        RETURN QUERY SELECT nested.ref_value
          FROM a_www_object_reference_values(v_raw_type_id, in_value, false) AS nested(ref_value);
    END IF;
END;
$$ LANGUAGE plpgsql STABLE;

DROP PROCEDURE IF EXISTS a_www_require_type_site CASCADE;
CREATE OR REPLACE FUNCTION a_view_parameter_value(in_id text, wire jsonb, is_list boolean) RETURNS text
LANGUAGE plpgsql STABLE AS $parameter$
DECLARE
    t record;
    atom jsonb;
    atoms jsonb;
    expected_tag integer;
    expected_json_type text;
    elements text[] := '{}';
    decoded text;
BEGIN
    SELECT * INTO STRICT t FROM a_type_map WHERE id=in_id AND t_typ IN ('d','f','u') AND typ<>'md_blob';
    IF is_list THEN
        IF jsonb_typeof(wire) IS DISTINCT FROM 'object' OR wire - ARRAY['kind','value'] <> '{}'
           OR wire->>'kind' IS DISTINCT FROM 'list' OR jsonb_typeof(wire->'value') IS DISTINCT FROM 'array' THEN
            RAISE EXCEPTION 'Custom-query list parameter is malformed';
        END IF;
        atoms := wire->'value';
    ELSE atoms := jsonb_build_array(wire);
    END IF;
    expected_tag := CASE WHEN t.t_typ IN ('f','u') THEN 0 WHEN t.typ='md_boolean' THEN 1
        WHEN t.typ='md_number' THEN 2 WHEN t.typ='md_string' THEN 3 ELSE 4 END;
    expected_json_type := CASE expected_tag WHEN 1 THEN 'boolean' WHEN 2 THEN 'number' ELSE 'string' END;
    FOR atom IN SELECT value FROM jsonb_array_elements(atoms) LOOP
        IF jsonb_typeof(atom) IS DISTINCT FROM 'array' OR jsonb_array_length(atom) <> 2
           OR atom->0 IS DISTINCT FROM to_jsonb(expected_tag)
           OR (CASE WHEN expected_tag=1 THEN NOT (atom->1 IN ('0','1','true','false')) ELSE jsonb_typeof(atom->1) IS DISTINCT FROM expected_json_type END) THEN
            RAISE EXCEPTION 'Custom-query parameter has the wrong published type: %',t.type_name;
        END IF;
        EXECUTE format('SELECT (%s)::text',a_conf_json_value_sql('field',t.id,'a',CASE WHEN expected_tag=1 THEN to_jsonb(atom->1 IN ('true','1')) ELSE atom->1 END)) INTO decoded;
        elements := array_append(elements,decoded);
    END LOOP;
    IF NOT is_list THEN RETURN elements[1]; END IF;
    EXECUTE format('SELECT ($1::%I.%I[])::text',
        CASE WHEN t.typ::text='md_shared_scalar' THEN 'app' ELSE current_schema() END,t.type_name) INTO decoded USING elements;
    RETURN decoded;
END $parameter$;
REVOKE ALL ON FUNCTION a_view_parameter_value(text,jsonb,boolean) FROM PUBLIC,r1_runtime;

CREATE PROCEDURE a_www_require_type_site(
    IN ctx a_ctx,
    INOUT result a_result,
    IN in_type_id text
) AS
$$
DECLARE
    v_allowed boolean;
BEGIN
    IF result.failed THEN RETURN; END IF;
    IF ctx.site IS NULL THEN
        call a_log_error(result.msg, result.failed, 'Runtime site context is unavailable');
        RETURN;
    END IF;

    SELECT ctx.site = ANY(tm.sites)
      INTO v_allowed
      FROM a_type_map tm
     WHERE tm.id = in_type_id
       AND tm.pg_object_kind = 'table';
    IF NOT FOUND THEN
        call a_log_error(result.msg, result.failed, 'Runtime type metadata is unavailable');
    ELSIF NOT coalesce(v_allowed, false) THEN
        call a_log_error(result.msg, result.failed, 'Runtime type is unavailable for the current site');
        PERFORM a_event_log_emit(ctx, '_$Access$_.AccessDenied',
            ('00000000-0000-0000-0000-00000000' || right(in_type_id, 4))::uuid,
            'Type is unavailable for the current site', '', 2::smallint);
    END IF;
END;
$$ LANGUAGE plpgsql;

CREATE PROCEDURE a_call_www_view_query(
    IN ctx a_ctx,
    INOUT result a_result,
    in in_json jsonb,
    inout out_json jsonb,
    in in_target_ref uuid DEFAULT NULL,
    in in_admit_only boolean DEFAULT false
) AS
$$
DECLARE
    v_view_ref_text text;
    v_view_ref uuid;
    v_view_type_id text;
    v_view_table_name text;
    v_view_ref_field_name text;
    v_view_main_field_name text;
    v_view_custom_field_name text;
    v_view_row jsonb;
    v_view_fields jsonb;
    v_view_fields_field_name text;
    v_fields_row_type_id text;
    v_schema_item_field_name text;
    v_schema_field_type_id text;
    v_schema_field_field_name text;
    v_schema_field_value_type_name text;
    v_schema_field_source_type_name text;
    v_schema_field_source_field_name text;
    v_schema_field_value_role_name text;
    v_unsupported_field_id text;
    v_unsupported_field_name text;
    v_auto_main_suffix text;
    v_main_ref_text text;
    v_main_type_id text;
    v_main_table_name text;
    v_main_relation_oid oid;
    v_main_ref_field_name text;
    v_main_ref_type_id text;
    v_parent_field_name text;
    v_parent_type_id text;
    v_is_group_field_name text;
    v_key_fields text[];
    v_key_field text;
    v_key_type text;
    v_key_parts text := '';
    v_key_component_expr text;
    v_key_field_typ text;
    v_main_key_not_null boolean;
    v_main_key_match text := '';
    v_custom_query boolean := false;
    v_published_main_type_id text;
    v_published_sites a_site_ref[];
    v_source_kind text;
    v_source_relation_name text;
    v_source_relation_oid oid;
    v_required_recorder boolean := false;
    v_register_source_type_id text;
    v_register_result_type_id text;
    v_register_operation text;
    v_parameter_schema jsonb := '[]'::jsonb;
    v_published_source_sql text;
    v_custom_parameter_type record;
    v_custom_parameter_text text;
    v_custom_parameter_expr text;
    v_virtual_parameters jsonb := '{}'::jsonb;
    v_virtual_parameter jsonb;
    v_virtual_parameter_name text;
    v_virtual_seen_names text[] := '{}';
    v_virtual_plan_sql text;
    v_virtual_plan_bindings jsonb;
    v_source_from_sql text;
    v_recorder_field_name text;
    v_recorder_type_name text;
    v_recorder_value uuid;
    v_request_bindings jsonb := '{}'::jsonb;
    v_request_columns jsonb;
    v_column jsonb;
    v_column_field_name text;
    v_column_field_typ a_attr_typ;
    v_column_field_type_id text;
    v_column_field_type_t_typ a_t_typ;
    v_raw_type record;
    v_field_expr text;
    v_child_expr text;
    v_column_expr text;
    v_projection_select_args text[] := '{}';
    v_context jsonb;
    v_characteristic_binding jsonb;
    v_characteristic_scope jsonb;
    v_characteristic_kind uuid;
    v_characteristic_values jsonb := '{}'::jsonb;
    v_characteristic_field text;
    v_plan jsonb := '{"joins": "", "paths": {}, "join_keys": {}}';
    v_resolved jsonb;
    hierarchy_plan record;
    v_filter_sql text;
    v_search_sql text;
    v_order_sql text;
    v_requested_order_terms jsonb;
    v_fixed_settings jsonb := '{}';
    v_fixed_filter_sql text;
    v_fixed_order_sql text;
    v_fixed_field record;
    v_fixed_raw jsonb;
    v_fixed_part record;
    v_fixed_part_json jsonb;
    v_published_nonnull_columns text[] := '{}';
    v_has_register_functions boolean := false;
    v_interval_key text;
    v_interval_columns text[];
    v_interval_filters text[];
    v_interval_field record;
    v_interval_grain text;
    v_parent_is_not_null boolean := false;
    v_defer_page_payload boolean := false;
    v_base_payload_sql text := '';
    v_column_index integer := 0;
    v_target_expr text;
    v_page_has_children_expr text;

    v_source_select_args text[] := '{}';
    v_source_expr text;
    v_data_expr text;
    v_row_key_expr text;
    v_row_key_valid_expr text;
    v_rows jsonb;
    v_window_result jsonb;
    v_branch jsonb;
    v_branch_mode integer;
    v_branch_parent uuid;
    v_branch_filter_sql text;
    v_branch_data_expr text;
    v_branch_has_children_expr text;
    v_branch_from text;
    v_branch_key_expr text;
    v_branch_valid_expr text;
    v_branch_source_expr text;
    v_branch_order_terms jsonb;
    v_branch_unique_ref boolean;
    v_expansion_rows jsonb;
    v_expansion_node jsonb;
    v_initial_level integer;
    v_expansion_index integer;
    v_branch_retention_expr text := 'false';
    v_retained_rows jsonb := '[]'::jsonb;
    v_focus_ref uuid;
    v_focus_match text;
    v_focus_sql text;
    v_focus_parts text[] := '{}';
    v_focus_path jsonb;
    v_open_size integer;
    v_open_count integer;
    v_open_index integer;
    v_open_scope jsonb;
    v_open_anchor jsonb;
    v_open_request jsonb;
    v_open_response jsonb;
    v_open_windows jsonb := '[]'::jsonb;
    v_group_levels jsonb := '[]'::jsonb;
    v_group_prefix jsonb;
    v_group_level jsonb;
    v_group_field jsonb;
    v_group_value_plan jsonb;
    v_group_presentation_field jsonb;
    v_group_presentation_plan jsonb;
    v_group_part jsonb;
    v_group_index integer;
    v_group_type_id text;
    v_group_family text;
    v_group_slots text[];
    v_group_filter_sql text;
    v_group_norm_expr text;
    v_group_sort_expr text;
    v_group_caption_expr text;
    v_group_null_values_expr text;
    v_seen_group_paths text[] := '{}';
    v_seen_column_ids text[] := '{}';
    v_row_count integer;
    v_row_limit integer := 1000;
    v_report jsonb := in_json -> '14';
    v_export boolean := false;
    v_sums text[] := '{}';
    v_sums_expr text;
    v_report_result jsonb;
    v_report_ctes text;
    v_report_detail_filter text := 'true';
    v_request_view_id CONSTANT text := a_www_protocol_field_id('view.request.view');
    v_request_columns_id CONSTANT text := a_www_protocol_field_id('view.request.columns');
    v_response_data_id CONSTANT text := a_www_protocol_field_id('view.response.data');
    v_response_refs_id CONSTANT text := a_www_protocol_field_id('view.response.refs');
BEGIN
    IF result.failed THEN RETURN; END IF;

    IF jsonb_typeof(in_json) IS DISTINCT FROM 'object' THEN
        call a_log_error(result.msg, result.failed, 'View request must be an ID-mode object');
        RETURN;
    END IF;
    IF (SELECT count(*) FROM jsonb_object_keys(in_json)) <>
        5 + (CASE WHEN in_json ? '6' THEN 1 ELSE 0 END) +
        (CASE WHEN in_json ? '7' THEN 1 ELSE 0 END) +
        (CASE WHEN in_json ? '8' THEN 1 ELSE 0 END) +
        (CASE WHEN in_json ? '10' THEN 1 ELSE 0 END) +
        (CASE WHEN in_json ? '11' THEN 1 ELSE 0 END) +
        (CASE WHEN in_json ? '12' THEN 1 ELSE 0 END) +
        (CASE WHEN in_json ? '13' THEN 1 ELSE 0 END) +
        (CASE WHEN in_json ? '14' THEN 1 ELSE 0 END)
       OR jsonb_typeof(in_json -> '3') IS DISTINCT FROM 'object'
       OR jsonb_typeof(in_json -> '4') IS DISTINCT FROM 'object'
       OR jsonb_typeof(in_json -> '5') IS DISTINCT FROM 'object'
       OR NOT in_json ? v_request_view_id
       OR NOT in_json ? v_request_columns_id
       OR jsonb_typeof(in_json -> v_request_view_id) <> 'string'
       OR jsonb_typeof(in_json -> v_request_columns_id) <> 'array'
    THEN
        call a_log_error(result.msg, result.failed, 'View request must contain view, columns, filter, order and search field ids');
        RETURN;
    END IF;
    v_request_columns := in_json -> v_request_columns_id;
    IF v_report IS NOT NULL THEN
        IF in_target_ref IS NOT NULL OR in_json ? '10'
           OR (in_json ? '7' AND NOT (in_json ? '6' OR in_json -> '7' ? '4'))
           OR jsonb_typeof(v_report) <> 'array'
           OR jsonb_array_length(v_report) <> 1 + jsonb_array_length(v_request_columns)
           OR EXISTS (SELECT FROM jsonb_array_elements(v_report) flag WHERE jsonb_typeof(flag) <> 'boolean') THEN
            RAISE EXCEPTION 'A flat View report requires an export flag and one SUM flag per column';
        END IF;
        v_export := (v_report ->> 0)::boolean;
        IF v_export AND in_json ?| ARRAY['6','7'] THEN
            RAISE EXCEPTION 'A full report export cannot specify a window or branch';
        END IF;
        IF v_export THEN v_row_limit := 50000; END IF;
    END IF;
    IF in_json ? '10' AND (in_json -> '10' IS DISTINCT FROM 'true'::jsonb OR
        jsonb_array_length(v_request_columns) <> 0 OR in_json ?| ARRAY['6','7','8']) THEN
        RAISE EXCEPTION 'Characteristic capability request requires an empty projection';
    END IF;
    IF in_json ? '7' AND NOT in_json ? '6' AND NOT (in_json -> '7' ? '4') THEN
        RAISE EXCEPTION 'A branch scope requires a window request';
    END IF;
    IF (in_json ? '6' OR in_json ? '7') AND in_target_ref IS NOT NULL THEN
        RAISE EXCEPTION 'Exact target refresh does not accept a window';
    END IF;
    IF in_json ? '7' THEN
        v_branch := in_json -> '7';
        PERFORM a_list_object(v_branch, ARRAY['1','2','3','4','5','6','7','8']);
        IF v_branch ? '8' AND jsonb_typeof(v_branch -> '8') IS DISTINCT FROM 'array' THEN
            RAISE EXCEPTION 'Branch retained identities must be an array';
        END IF;
        IF NOT v_branch ?& ARRAY['1','2','3']
           OR jsonb_typeof(v_branch -> '1') IS DISTINCT FROM 'number'
           OR v_branch ->> '1' NOT IN ('1', '2')
           OR jsonb_typeof(v_branch -> '2') IS DISTINCT FROM 'array'
           OR (v_branch ? '4' AND (jsonb_typeof(v_branch -> '4') NOT IN ('string', 'null', 'array')
               OR (jsonb_typeof(v_branch -> '4') = 'array' AND v_branch ->> '1' <> '2')
               OR in_json ? '6')) THEN
            RAISE EXCEPTION 'Invalid Dynamic View branch request';
        END IF;
        v_branch_mode := (v_branch ->> '1')::integer;
        IF v_branch ? '7' THEN
            IF NOT v_branch ?& ARRAY['4','5','6']
               OR jsonb_typeof(v_branch -> '4') NOT IN ('string', 'array')
               OR jsonb_typeof(v_branch -> '7') IS DISTINCT FROM 'number'
               OR (v_branch ->> '7') !~ '^[0-9]+$'
               OR (v_branch ->> '7')::numeric NOT BETWEEN 1 AND 1000
               OR v_branch -> '3' IS DISTINCT FROM (CASE WHEN v_branch_mode = 1 THEN 'null'::jsonb ELSE '[]'::jsonb END) THEN
                RAISE EXCEPTION 'Invalid opening branch window request';
            END IF;
            v_open_size := (v_branch ->> '7')::integer;
        END IF;
        IF (v_branch ? '5') <> (v_branch ? '6') THEN
            RAISE EXCEPTION 'Tree expansion requires both rows and initial level';
        END IF;
        IF v_branch ? '5' THEN
            IF jsonb_typeof(v_branch -> '5') IS DISTINCT FROM 'array'
               OR jsonb_array_length(v_branch -> '5') > 1000
               OR jsonb_typeof(v_branch -> '6') IS DISTINCT FROM 'number'
               OR v_branch ->> '6' NOT IN ('-1','0','1') THEN
                RAISE EXCEPTION 'Invalid tree expansion state';
            END IF;
            v_expansion_rows := v_branch -> '5';
            v_initial_level := (v_branch ->> '6')::integer;
            IF (SELECT count(*) <> count(DISTINCT value) FROM jsonb_array_elements(v_expansion_rows)) THEN
                RAISE EXCEPTION 'Duplicate tree expansion key';
            END IF;
        END IF;
    END IF;

    v_view_ref_text := in_json ->> v_request_view_id;
    BEGIN
        v_view_ref := v_view_ref_text::uuid;
    EXCEPTION WHEN invalid_text_representation THEN
        call a_log_error(result.msg, result.failed, 'View field id 1 must be a UUID');
        RETURN;
    END;

    IF a_www_uuid_type_suffix(v_view_ref) <> a_www_type_suffix_from_code(-20) THEN
        call a_log_error(result.msg, result.failed, 'View reference has an invalid type id');
        RETURN;
    END IF;

    v_auto_main_suffix := a_www_auto_view_main_type_suffix(v_view_ref);
    IF v_auto_main_suffix IS NOT NULL THEN
        IF v_auto_main_suffix = '0000' THEN
            call a_log_error(result.msg, result.failed, 'Auto View reference has no main table type id');
            RETURN;
        END IF;
        v_main_type_id := a_www_physical_type_id('1', v_auto_main_suffix);
    ELSE
        v_view_type_id := a_www_persistent_type_id(v_view_ref);
        SELECT tm.type_name INTO v_view_table_name
          FROM a_type_map tm
         WHERE tm.id = v_view_type_id AND tm.pg_object_kind = 'table';
        SELECT fm.field_name INTO v_view_ref_field_name
          FROM a_type_field_map fm
         WHERE fm.owner_id = v_view_type_id AND fm.field_id = a_www_protocol_field_id('standard.ref');
        SELECT fm.field_name INTO v_view_main_field_name
          FROM a_type_field_map fm
         WHERE fm.owner_id = v_view_type_id AND fm.field_id = a_www_protocol_field_id('dynamic_view.main_table');
        SELECT fm.field_name INTO v_view_custom_field_name
          FROM a_type_field_map fm
         WHERE fm.owner_id = v_view_type_id AND fm.field_id = a_www_protocol_field_id('dynamic_view.custom_query');
        IF v_view_table_name IS NULL OR v_view_ref_field_name IS NULL OR v_view_main_field_name IS NULL
           OR v_view_custom_field_name IS NULL
        THEN
            call a_log_error(result.msg, result.failed, 'Published View metadata is unavailable');
            RETURN;
        END IF;

        EXECUTE format('SELECT to_jsonb(v) FROM %1$I AS v WHERE %2$I = $1::uuid',
            v_view_table_name, v_view_ref_field_name)
        INTO v_view_row USING v_view_ref;
        v_main_ref_text := nullif(v_view_row ->> v_view_main_field_name, '');
        v_custom_query := NOT a_www_json_is_default(v_view_row -> v_view_custom_field_name);
        IF v_view_row IS NULL OR (v_main_ref_text IS NULL AND NOT v_custom_query) THEN
            call a_log_error(result.msg, result.failed, 'Published View or its main table is unavailable');
            RETURN;
        END IF;

        FOREACH v_unsupported_field_id IN ARRAY ARRAY[
            a_www_protocol_field_id('dynamic_view.parameters'),
            a_www_protocol_field_id('dynamic_view.settings'),
            a_www_protocol_field_id('dynamic_view.dynamic_data_read'),
            a_www_protocol_field_id('dynamic_view.get_invisible_field_presentations'),
            a_www_protocol_field_id('dynamic_view.auto_save_user_settings')
        ] LOOP
            v_unsupported_field_name := a_www_field_name(v_view_type_id, v_unsupported_field_id);
            IF v_unsupported_field_name IS NULL THEN
                call a_log_error(result.msg, result.failed, 'Published View executable metadata is incomplete');
                RETURN;
            END IF;
            IF NOT a_www_json_is_default(v_view_row -> v_unsupported_field_name) THEN
                call a_log_error(result.msg, result.failed,
                    'Published View field ' || v_unsupported_field_name || ' is unsupported by the current execution profile');
                RETURN;
            END IF;
        END LOOP;

        IF v_custom_query THEN
            SELECT fm.field_name,
                   CASE WHEN fm.field_type_t_typ = 's'
                       THEN a_www_physical_type_id('2', right(fm.field_type_id, 4))
                       ELSE fm.field_type_id
                   END
              INTO v_view_fields_field_name, v_fields_row_type_id
              FROM a_type_field_map fm
             WHERE fm.owner_id = v_view_type_id
               AND fm.field_id = a_www_protocol_field_id('dynamic_view.fields')
               AND fm.field_typ = 't';
            IF NOT FOUND THEN
                call a_log_error(result.msg, result.failed, 'Published custom-query fields$ metadata is unavailable');
                RETURN;
            END IF;
            SELECT fm.field_name,
                   CASE WHEN fm.field_type_t_typ = 's'
                       THEN a_www_physical_type_id('2', right(fm.field_type_id, 4))
                       ELSE fm.field_type_id
                   END
              INTO v_schema_item_field_name, v_schema_field_type_id
              FROM a_type_field_map fm
             WHERE fm.owner_id = v_fields_row_type_id
               AND fm.field_id = a_www_protocol_field_id('schema_data_set_fields.field');
            IF NOT FOUND THEN
                call a_log_error(result.msg, result.failed, 'Published custom-query fields$ row metadata is unavailable');
                RETURN;
            END IF;
            SELECT a_www_field_name(
                       v_schema_field_type_id,
                       a_www_protocol_field_id('schema_data_set_field.field')
                   ),
                   a_www_field_name(
                       v_schema_field_type_id,
                       a_www_protocol_field_id('schema_data_set_field.value_type')
                   ),
                   a_www_field_name(
                       v_schema_field_type_id,
                       a_www_protocol_field_id('schema_data_set_field.source_type')
                   ),
                   a_www_field_name(
                       v_schema_field_type_id,
                       a_www_protocol_field_id('schema_data_set_field.source_field')
                   ),
                   a_www_field_name(
                       v_schema_field_type_id,
                       a_www_protocol_field_id('schema_data_set_field.value_role')
                   )
              INTO v_schema_field_field_name,
                   v_schema_field_value_type_name,
                   v_schema_field_source_type_name,
                   v_schema_field_source_field_name,
                   v_schema_field_value_role_name;
            IF v_schema_field_field_name IS NULL OR v_schema_field_value_type_name IS NULL OR
               v_schema_field_source_type_name IS NULL OR v_schema_field_source_field_name IS NULL OR
               v_schema_field_value_role_name IS NULL THEN
                call a_log_error(result.msg, result.failed, 'Published custom-query field metadata is unavailable');
                RETURN;
            END IF;
            v_view_fields := v_view_row -> v_view_fields_field_name;
            IF jsonb_typeof(v_view_fields) <> 'array' OR jsonb_array_length(v_view_fields) = 0 THEN
                call a_log_error(result.msg, result.failed, 'Published custom-query View has no materialized fields');
                RETURN;
            END IF;
        ELSE
            v_unsupported_field_name := a_www_field_name(
                v_view_type_id,
                a_www_protocol_field_id('dynamic_view.fields')
            );
            IF v_unsupported_field_name IS NULL THEN
                call a_log_error(result.msg, result.failed, 'Published View executable metadata is incomplete');
                RETURN;
            END IF;
            IF NOT a_www_json_is_default(v_view_row -> v_unsupported_field_name) THEN
                call a_log_error(result.msg, result.failed,
                    'Published View field ' || v_unsupported_field_name || ' is unsupported by the current execution profile');
                RETURN;
            END IF;
        END IF;

        IF v_main_ref_text IS NOT NULL AND (v_main_ref_text !~ '^(1[0-9a-f]{4}|[0-9a-f]{4})$' OR NOT EXISTS (
            SELECT 1
              FROM a_type_map tm
             WHERE tm.id = a_www_physical_type_id('1', right(v_main_ref_text, 4))
               AND tm.t_typ = 't'
               AND tm.pg_object_kind = 'table'
        )) THEN
            call a_log_error(result.msg, result.failed, 'Published View main table type id is invalid');
            RETURN;
        END IF;
        IF v_main_ref_text IS NOT NULL THEN v_main_type_id := a_www_physical_type_id('1', right(v_main_ref_text, 4)); END IF;
    END IF;

    IF v_main_type_id IS NOT NULL THEN
        SELECT tm.type_name, tm.class_oid INTO v_main_table_name, v_main_relation_oid
          FROM a_type_map tm
         WHERE tm.id = v_main_type_id AND tm.pg_object_kind = 'table';
        SELECT fm.field_name, fm.field_type_id INTO v_main_ref_field_name, v_main_ref_type_id
          FROM a_type_field_map fm
         WHERE fm.owner_id = v_main_type_id AND fm.field_id = a_www_protocol_field_id('standard.ref');
        IF v_main_table_name IS NULL THEN
            call a_log_error(result.msg, result.failed, 'View main table metadata is unavailable');
            RETURN;
        END IF;
        call a_www_require_type_site(ctx, result, v_main_type_id);
        IF result.failed THEN RETURN; END IF;
    END IF;
    IF v_auto_main_suffix IS NOT NULL THEN
        v_source_kind := 'table';
        v_source_relation_name := v_main_table_name;
        v_source_relation_oid := v_main_relation_oid;
        v_required_recorder := false;
        v_source_from_sql := format('%I.%I AS r', current_schema(), v_source_relation_name);
    ELSE
        SELECT published.main_type_id,
               published.sites,
               published.source_kind,
               published.source_relation_oid,
               published.key_type,
               published.key_fields,
               published.required_recorder,
               published.register_source_type_id,
               published.register_result_type_id,
               published.register_operation,
               published.parameter_schema,
               published.source_sql,
               published.nonnull_columns,
               EXISTS (
                   SELECT 1
                     FROM a_generated_register_function_map f
                    WHERE f.view_ref = published.view_ref
               ),
               source_class.relname
          INTO v_published_main_type_id,
               v_published_sites,
               v_source_kind,
               v_source_relation_oid,
               v_key_type,
               v_key_fields,
               v_required_recorder,
               v_register_source_type_id,
               v_register_result_type_id,
               v_register_operation,
               v_parameter_schema,
               v_published_source_sql,
               v_published_nonnull_columns,
               v_has_register_functions,
               v_source_relation_name
          FROM a_dynamic_view_map published
          JOIN pg_class source_class ON source_class.oid = published.source_relation_oid
          JOIN pg_namespace source_namespace ON source_namespace.oid = source_class.relnamespace
         WHERE published.view_ref = v_view_ref
           AND source_namespace.nspname = current_schema();
        IF NOT FOUND THEN
            call a_log_error(result.msg, result.failed, 'Dynamic View is detached from the active publication');
            RETURN;
        END IF;
        IF v_published_main_type_id IS DISTINCT FROM v_main_type_id THEN
            call a_log_error(result.msg, result.failed, 'Published Dynamic View main table does not match its active publication');
            RETURN;
        END IF;
        IF (ctx.site = ANY(v_published_sites)) IS NOT TRUE THEN
            call a_log_error(result.msg, result.failed, 'Dynamic View is not available for this site');
            RETURN;
        END IF;
        IF v_source_kind = 'register_virtual' THEN
            IF NOT v_custom_query OR v_main_type_id IS NOT NULL OR
                v_published_source_sql IS NOT NULL AND NOT EXISTS (SELECT FROM pg_class c WHERE c.oid=v_source_relation_oid AND c.relkind='v' AND c.reloptions @> ARRAY['security_invoker=true'] AND obj_description(c.oid,'pg_class')='R1 custom Dynamic View '||v_view_ref::text) OR
                v_published_source_sql IS NULL AND NOT EXISTS (SELECT 1 FROM a_type_map result_type
                    WHERE result_type.id = v_register_result_type_id
                      AND result_type.class_oid = v_source_relation_oid
                      AND result_type.t_typ = 't' AND result_type.pg_object_kind = 'table') THEN
                RAISE EXCEPTION 'Published register virtual source is unavailable';
            END IF;
        ELSIF v_custom_query THEN
            IF v_source_kind <> 'view' OR NOT EXISTS (
                SELECT 1
                  FROM pg_class source_class
                 WHERE source_class.oid = v_source_relation_oid
                   AND source_class.relkind = 'v'
                   AND coalesce(source_class.reloptions, '{}'::text[]) @> ARRAY['security_invoker=true']
                   AND obj_description(source_class.oid, 'pg_class') = 'R1 custom Dynamic View ' || v_view_ref::text
            ) THEN
                call a_log_error(result.msg, result.failed, 'Published custom-query security-invoker View is unavailable');
                RETURN;
            END IF;
        ELSIF v_source_kind <> 'table' OR v_source_relation_oid IS DISTINCT FROM v_main_relation_oid THEN
            call a_log_error(result.msg, result.failed, 'Published standard Dynamic View source does not match its main table');
            RETURN;
        END IF;
    END IF;
    IF v_source_kind = 'register_virtual' THEN
        IF in_json ? '8' AND jsonb_typeof(in_json -> '8') IS DISTINCT FROM 'array' THEN
            RAISE EXCEPTION 'Register virtual parameters must be a named array';
        END IF;
        FOR v_virtual_parameter IN SELECT value FROM jsonb_array_elements(coalesce(in_json -> '8', '[]'::jsonb)) LOOP
            IF jsonb_typeof(v_virtual_parameter) IS DISTINCT FROM 'array'
               OR jsonb_array_length(v_virtual_parameter) <> 2
               OR jsonb_typeof(v_virtual_parameter -> 0) IS DISTINCT FROM 'string' THEN
                RAISE EXCEPTION 'Register virtual parameter entry is malformed';
            END IF;
            v_virtual_parameter_name := v_virtual_parameter ->> 0;
            IF v_virtual_parameter_name = ANY(v_virtual_seen_names)
               OR NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_parameter_schema) declared
                   WHERE declared ->> 'name' = v_virtual_parameter_name) THEN
                RAISE EXCEPTION 'Register virtual parameter is duplicate or unpublished: %', v_virtual_parameter_name;
            END IF;
            v_virtual_seen_names := v_virtual_seen_names || v_virtual_parameter_name;
            IF jsonb_typeof(v_virtual_parameter -> 1) IS DISTINCT FROM 'object'
               OR jsonb_typeof(v_virtual_parameter -> 1 -> 'kind') IS DISTINCT FROM 'string'
               OR NOT (v_virtual_parameter -> 1) ? 'value' THEN
                RAISE EXCEPTION 'Register virtual parameter % is malformed', v_virtual_parameter_name;
            END IF;
            IF v_virtual_parameter_name = 'filter' THEN
                IF v_virtual_parameter -> 1 ->> 'kind' IS DISTINCT FROM 'source_filter' THEN
                    RAISE EXCEPTION 'Register source filter needs its published typed value';
                END IF;
                v_virtual_parameters := jsonb_set(v_virtual_parameters, ARRAY['filter'],
                    a_register_source_filter_from_q_filter(v_register_source_type_id, v_virtual_parameter -> 1 -> 'value'));
            ELSIF v_virtual_parameter_name = 'periodicity' THEN
                IF v_virtual_parameter -> 1 ->> 'kind' IS DISTINCT FROM 'periodicity' THEN
                    RAISE EXCEPTION 'Turnover periodicity needs its published typed value';
                END IF;
                v_virtual_parameters := jsonb_set(v_virtual_parameters, ARRAY['periodicity'],
                    to_jsonb((ARRAY['none','day','month','second','minute','hour','week','ten_days','quarter','half_year','year','recorder','auto'])[
                        a_list_enum(v_virtual_parameter -> 1 -> 'value', -1336, ARRAY[0,1,2,3,4,5,6,7,8,9,10,11,12]) + 1]));
            ELSE
                v_virtual_parameters := jsonb_set(v_virtual_parameters, ARRAY[v_virtual_parameter_name], v_virtual_parameter -> 1);
            END IF;
        END LOOP;
        IF EXISTS (SELECT 1 FROM jsonb_array_elements(v_parameter_schema) declared
            WHERE declared ->> 'required' = 'true' AND declared ->> 'name' <> ALL(v_virtual_seen_names)) THEN
            RAISE EXCEPTION 'Register virtual source lacks a required parameter';
        END IF;
        IF v_published_source_sql IS NOT NULL THEN
            v_interval_key := coalesce(v_virtual_parameters->>'periodicity','none');
            FOREACH v_virtual_parameter_name IN ARRAY ARRAY['begin','end'] LOOP
                IF v_virtual_parameters ? v_virtual_parameter_name THEN
                    SELECT * INTO STRICT v_custom_parameter_type FROM a_register_decode_query_boundary(v_register_source_type_id,'turnovers',
                        v_virtual_parameters->v_virtual_parameter_name->>'kind',v_virtual_parameters->v_virtual_parameter_name->'value');
                    v_request_bindings := jsonb_set(v_request_bindings,ARRAY[v_virtual_parameter_name],to_jsonb(
                        ROW(v_custom_parameter_type.out_period,v_custom_parameter_type.out_recorder,v_custom_parameter_type.out_inclusive)::sys_register_boundary::text));
                END IF;
            END LOOP;
            v_interval_filters := '{}';
            FOR v_interval_field IN SELECT e.key,e.value,f.field_name,f.field_type_id,f.field_typ FROM jsonb_each(v_virtual_parameters->'filter') e
                LEFT JOIN a_type_field_map f ON f.owner_id=v_register_source_type_id AND f.field_id=e.key AND f.field_typ='d' LOOP
                IF v_interval_field.field_name IS NULL THEN RAISE EXCEPTION 'Turnover filters require dimensions'; END IF;
                v_interval_filters := array_append(v_interval_filters,a_register_filter_predicate('r',v_interval_field.field_name,
                    v_interval_field.field_type_id,v_interval_field.field_typ,v_interval_field.value));
            END LOOP;
        ELSE
            SELECT plan.out_sql, plan.out_bindings INTO v_virtual_plan_sql, v_virtual_plan_bindings
              FROM a_register_virtual_source_plan(v_register_result_type_id, v_register_operation,
                  v_virtual_parameters, 'source') AS plan;
            v_request_bindings := v_virtual_plan_bindings;
            v_source_from_sql := format('(SELECT (virtual_row.record_value).* FROM (%s) AS virtual_row) AS r',
                v_virtual_plan_sql);
        END IF;
    ELSIF v_source_kind = 'view' AND jsonb_array_length(v_parameter_schema) > 0 THEN
        IF v_published_source_sql IS NULL OR
           jsonb_typeof(coalesce(in_json -> '8', '[]'::jsonb)) IS DISTINCT FROM 'array' THEN
            RAISE EXCEPTION 'Parameterized custom-query View needs its published source and named values';
        END IF;
        FOR v_virtual_parameter IN SELECT value FROM jsonb_array_elements(coalesce(in_json -> '8', '[]'::jsonb)) LOOP
            IF jsonb_typeof(v_virtual_parameter) IS DISTINCT FROM 'array'
               OR jsonb_array_length(v_virtual_parameter) <> 2
               OR jsonb_typeof(v_virtual_parameter -> 0) IS DISTINCT FROM 'string'
                OR jsonb_typeof(v_virtual_parameter -> 1) NOT IN ('array', 'object')
                OR (jsonb_typeof(v_virtual_parameter -> 1) = 'array'
                    AND jsonb_array_length(v_virtual_parameter -> 1) <> 2) THEN
                RAISE EXCEPTION 'Custom-query parameter entry is malformed';
            END IF;
            v_virtual_parameter_name := v_virtual_parameter ->> 0;
            IF v_virtual_parameter_name = ANY(v_virtual_seen_names) THEN
                RAISE EXCEPTION 'Custom-query parameter is duplicated: %', v_virtual_parameter_name;
            END IF;
            SELECT parameter_type.id, parameter_type.type_name, parameter_type.t_typ, parameter_type.typ,
                   coalesce((declared ->> 'is_list')::boolean,false) AS is_list, declared -> 'register_sources' AS register_sources
              INTO v_custom_parameter_type
              FROM jsonb_array_elements(v_parameter_schema) declared
              JOIN a_type_map parameter_type ON parameter_type.id = declared ->> 'type_id'
             WHERE declared ->> 'name' = v_virtual_parameter_name;
            IF NOT FOUND THEN
                RAISE EXCEPTION 'Custom-query parameter has the wrong published type: %', v_virtual_parameter_name;
            END IF;
            -- Validate every compiled use before the lossy domain/object cast, even
            -- when that register has no rows and SQL would not evaluate its predicate.
            IF v_custom_parameter_type.register_sources IS NOT NULL THEN
                PERFORM a_register_decode_query_boundary(source #>> '{}', 'balance',
                    CASE v_custom_parameter_type.type_name
                        WHEN 'sys_register_boundary' THEN 'boundary'
                        WHEN 'sys_accounting_boundary' THEN 'accounting_boundary'
                        WHEN 'sys_register_document_position' THEN 'position'
                        WHEN 'sys_accounting_position' THEN 'accounting_position'
                        ELSE 'time' END,
                    CASE WHEN v_custom_parameter_type.t_typ = 'c' THEN v_virtual_parameter -> 1 -> 'value'
                        ELSE v_virtual_parameter -> 1 -> 1 END)
                FROM jsonb_array_elements(v_custom_parameter_type.register_sources) source;
            END IF;
            IF v_custom_parameter_type.t_typ = 'c' AND
               v_custom_parameter_type.type_name IN ('sys_register_boundary', 'sys_register_document_position', 'sys_accounting_boundary', 'sys_accounting_position') THEN
                IF jsonb_typeof(v_virtual_parameter -> 1) IS DISTINCT FROM 'object'
                   OR (v_virtual_parameter -> 1 ->> 'kind') IS DISTINCT FROM
                      (CASE WHEN v_custom_parameter_type.type_name IN ('sys_register_boundary', 'sys_accounting_boundary')
                          THEN 'boundary' ELSE 'position' END)
                   OR jsonb_typeof(v_virtual_parameter -> 1 -> 'value') IS DISTINCT FROM 'object' THEN
                    RAISE EXCEPTION 'Custom-query boundary parameter is malformed: %', v_virtual_parameter_name;
                END IF;
                v_custom_parameter_expr := a_conf_json_value_sql('record',
                    v_custom_parameter_type.id, NULL, v_virtual_parameter -> 1 -> 'value');
                EXECUTE format('SELECT (%s)::text', v_custom_parameter_expr)
                  INTO v_custom_parameter_text;
            ELSE
                v_custom_parameter_text := a_view_parameter_value(v_custom_parameter_type.id,
                    v_virtual_parameter -> 1, v_custom_parameter_type.is_list);
            END IF;
            v_request_bindings := jsonb_set(v_request_bindings, ARRAY[v_virtual_parameter_name],
                coalesce(to_jsonb(v_custom_parameter_text), 'null'::jsonb));
            v_virtual_seen_names := v_virtual_seen_names || v_virtual_parameter_name;
        END LOOP;
        IF EXISTS (SELECT 1 FROM jsonb_array_elements(v_parameter_schema) declared
            WHERE declared ->> 'required' = 'true' AND declared ->> 'name' <> ALL(v_virtual_seen_names)) THEN
            RAISE EXCEPTION 'Custom-query View lacks a required parameter';
        END IF;
        v_source_from_sql := format('(%s) AS r', v_published_source_sql);
    ELSIF v_required_recorder THEN
        IF jsonb_typeof(in_json -> '8') IS DISTINCT FROM 'array'
           OR jsonb_array_length(in_json -> '8') <> 1
           OR jsonb_typeof(in_json -> '8' -> 0) IS DISTINCT FROM 'array'
           OR jsonb_array_length(in_json -> '8' -> 0) <> 2
           OR in_json -> '8' -> 0 ->> 0 IS DISTINCT FROM 'recorder'
           OR jsonb_typeof(in_json -> '8' -> 0 -> 1) IS DISTINCT FROM 'array'
           OR jsonb_array_length(in_json -> '8' -> 0 -> 1) <> 2
           OR in_json -> '8' -> 0 -> 1 -> 0 IS DISTINCT FROM '0'::jsonb
           OR jsonb_typeof(in_json -> '8' -> 0 -> 1 -> 1) IS DISTINCT FROM 'string' THEN
            RAISE EXCEPTION 'Published View requires one typed recorder parameter';
        END IF;
        SELECT fm.field_name, fm.field_type_name
          INTO v_recorder_field_name, v_recorder_type_name
          FROM a_type_field_map fm
         WHERE fm.owner_id = v_main_type_id AND fm.field_name = 'recorder$'
           AND fm.field_id = '-14' AND fm.field_type_t_typ IN ('f', 'u');
        IF NOT FOUND THEN RAISE EXCEPTION 'Published recorder field is unavailable'; END IF;
        BEGIN
            v_recorder_value := (in_json -> '8' -> 0 -> 1 ->> 1)::uuid;
        EXCEPTION WHEN invalid_text_representation THEN
            RAISE EXCEPTION 'View recorder parameter has the wrong published reference type';
        END;
        EXECUTE format('SELECT a_register_recorder_value($1, NULL::%I.%I, true)', current_schema(), v_recorder_type_name)
            USING v_recorder_value;
        v_request_bindings := jsonb_build_object('recorder', v_recorder_value::text);
    ELSIF in_json ? '8' THEN
        RAISE EXCEPTION 'Published View has no executable parameters';
    END IF;
    IF v_source_from_sql IS NULL THEN
        v_source_from_sql := format('%I.%I AS r', current_schema(), v_source_relation_name);
    END IF;
    IF v_auto_main_suffix IS NOT NULL THEN
        SELECT array_agg(attribute.attname::text ORDER BY key_column.ordinality)
          INTO v_key_fields
          FROM pg_constraint key_constraint
          CROSS JOIN LATERAL unnest(key_constraint.conkey) WITH ORDINALITY AS key_column(attnum, ordinality)
          JOIN pg_attribute attribute ON attribute.attrelid = key_constraint.conrelid AND attribute.attnum = key_column.attnum
         WHERE key_constraint.conrelid = v_main_relation_oid AND key_constraint.contype = 'p';
        v_key_type := CASE WHEN v_main_ref_field_name IS NOT NULL THEN 'field_value' ELSE 'row_key' END;
    END IF;
    IF coalesce(cardinality(v_key_fields), 0) = 0 THEN RAISE EXCEPTION 'Published View key fields are unavailable'; END IF;
    IF in_target_ref IS NOT NULL AND v_main_ref_field_name IS NULL THEN
        RAISE EXCEPTION 'Exact target refresh requires a persistent reference key';
    END IF;
    v_defer_page_payload := v_custom_query AND (in_json ? '6');
    IF v_defer_page_payload AND v_main_ref_field_name IS NOT NULL THEN
        v_base_payload_sql := format(', (r).%I AS __row_ref', v_main_ref_field_name);
        v_source_select_args := ARRAY[format(
            'jsonb_build_array(%L, false, to_jsonb((__selected.__row_ref)::text))',
            v_main_ref_type_id
        )];
    ELSIF v_main_ref_field_name IS NOT NULL THEN
        v_source_select_args := ARRAY[format(
            'jsonb_build_array(%L, false, to_jsonb(((r).%I)::text))',
            v_main_ref_type_id, v_main_ref_field_name
        )];
    END IF;
    FOREACH v_key_field IN ARRAY v_key_fields LOOP
        SELECT mapped_type.typ INTO v_key_field_typ
          FROM pg_attribute attribute
          JOIN a_type_map mapped_type ON mapped_type.type_oid = attribute.atttypid
         WHERE attribute.attrelid = v_source_relation_oid AND attribute.attname = v_key_field
           AND attribute.attnum > 0 AND NOT attribute.attisdropped;
        IF v_key_field_typ IS NULL THEN RAISE EXCEPTION 'Published View key type is unavailable: %', v_key_field; END IF;
        v_key_component_expr := CASE WHEN v_key_field_typ = 'md_number'
            THEN format('to_jsonb(((r).%I)::text)', v_key_field)
            ELSE format('to_jsonb((r).%I)', v_key_field) END;
        v_key_parts := concat_ws(', ', nullif(v_key_parts, ''), v_key_component_expr);
        IF v_main_type_id IS NOT NULL THEN
            SELECT attribute.attnotnull INTO STRICT v_main_key_not_null
              FROM pg_attribute attribute
             WHERE attribute.attrelid = v_main_relation_oid AND attribute.attname = v_key_field
               AND attribute.attnum > 0 AND NOT attribute.attisdropped;
            -- A nonnullable main key cannot match a NULL source component.
            -- Native equality preserves that result and permits a PK seek.
            -- Retain null-safe matching for a nullable physical component.
            v_main_key_match := concat_ws(' AND ', nullif(v_main_key_match, ''),
                format('(__main).%1$I %2$s (r).%1$I', v_key_field,
                    CASE WHEN v_main_key_not_null THEN '=' ELSE 'IS NOT DISTINCT FROM' END));
        END IF;
    END LOOP;
    v_row_key_expr := CASE WHEN v_key_type = 'field_value' THEN v_key_parts
        ELSE 'jsonb_build_array(' || v_key_parts || ')' END;
    v_row_key_valid_expr := CASE WHEN v_key_type = 'field_value' THEN
        format('((r).%I IS NOT NULL)', v_key_fields[1]) ELSE 'true' END;
    IF v_main_ref_field_name IS NOT NULL THEN
        v_row_key_valid_expr := v_row_key_valid_expr || format(
            ' AND ((r).%1$I)::uuid > %2$L::uuid', v_main_ref_field_name,
            '00000000-0000-0000-0000-00000000ffff');
    END IF;
    IF v_custom_query AND v_main_type_id IS NOT NULL THEN
        v_row_key_valid_expr := '(' || v_row_key_valid_expr || format(
            ' AND EXISTS (SELECT 1 FROM %I.%I AS __main WHERE %s))',
            current_schema(), v_main_table_name, v_main_key_match);
    END IF;

    v_context := jsonb_build_object('custom', v_custom_query, 'site', ctx.site, 'main_table', v_main_table_name, 'ref_field', v_main_ref_field_name,
        'v_main_type_id', v_main_type_id,
        'v_source_relation_oid', v_source_relation_oid,
        'v_view_fields', v_view_fields,
        'v_schema_item_field_name', v_schema_item_field_name,
        'v_schema_field_field_name', v_schema_field_field_name,
        'v_schema_field_value_type_name', v_schema_field_value_type_name,
        'v_schema_field_source_type_name', v_schema_field_source_type_name,
        'v_schema_field_source_field_name', v_schema_field_source_field_name,
        'v_schema_field_value_role_name', v_schema_field_value_role_name);
    v_context := v_context || jsonb_build_object('full_text', coalesce(
        (v_view_row ->> a_www_field_name(v_view_type_id, '15'))::boolean, false));
    IF v_auto_main_suffix IS NULL THEN
        SELECT field_name, field_type_id INTO STRICT v_fixed_field FROM a_type_field_map
        WHERE owner_id=v_view_type_id AND field_id='19';
        v_fixed_raw := v_view_row -> v_fixed_field.field_name;
        IF NOT a_www_json_is_default(v_fixed_raw) THEN
            -- Fixed View settings only execute filter$ ('5') and order$ ('6');
            -- avoid generating and executing the full q_settings JSON tree when empty.
            FOR v_fixed_part IN
                SELECT field_id, field_name, field_type_id
                  FROM a_type_field_map
                 WHERE owner_id = v_fixed_field.field_type_id
                   AND field_id IN ('5', '6')
                 ORDER BY field_id
            LOOP
                IF NOT a_www_json_is_default(v_fixed_raw -> v_fixed_part.field_name) THEN
                    EXECUTE format('SELECT %s FROM %I v WHERE %I=$1::uuid',
                        a_conf_full_json_expr(v_fixed_part.field_type_id,
                            format('((v).%I).%I', v_fixed_field.field_name, v_fixed_part.field_name), false),
                        v_view_table_name, v_view_ref_field_name)
                    INTO STRICT v_fixed_part_json USING v_view_ref;
                    v_fixed_settings := v_fixed_settings || jsonb_build_object(v_fixed_part.field_id, v_fixed_part_json);
                END IF;
            END LOOP;
        END IF;
    END IF;
    v_context := v_context || jsonb_build_object('fixed_settings',v_fixed_settings,
        'view_description',CASE WHEN v_auto_main_suffix IS NULL
            THEN v_view_row ->> a_www_field_name(v_view_type_id,'-2') ELSE '' END);
    IF NOT v_custom_query THEN
        v_characteristic_binding := a_characteristic_binding('object', v_main_type_id);
        v_characteristic_scope := a_characteristic_scope_at_site(v_characteristic_binding, ctx.site);
    END IF;
    IF in_json ? '11' THEN
        IF v_characteristic_scope IS NULL OR jsonb_typeof(in_json -> '11') IS DISTINCT FROM 'string' OR
            (in_json ->> '11') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
            RAISE EXCEPTION 'Characteristic kind is unavailable';
        END IF;
        v_characteristic_kind := (in_json ->> '11')::uuid;
        IF NOT a_characteristic_kind_visible(v_characteristic_scope, v_characteristic_kind) THEN
            RAISE EXCEPTION 'Characteristic kind is unavailable';
        END IF;
        v_request_bindings := v_request_bindings || jsonb_build_object('characteristic_kind', v_characteristic_kind);
    END IF;
    IF in_json ? '12' THEN
        IF v_characteristic_kind IS NULL OR jsonb_typeof(in_json -> '12') IS DISTINCT FROM 'object' THEN
            RAISE EXCEPTION 'Characteristic selectors require a selected kind and a field map';
        END IF;
        v_characteristic_values := a_characteristic_form_filter_values(v_characteristic_scope, in_json -> '12');
        v_request_bindings := v_request_bindings || jsonb_build_object('characteristic_filters', v_characteristic_values);
    END IF;
    IF v_characteristic_binding IS NOT NULL AND
        (NOT v_characteristic_binding ? 'applicability' OR v_characteristic_kind IS NOT NULL) THEN
        v_context := v_context || jsonb_build_object('characteristics',
            a_characteristic_definitions(v_characteristic_binding, ctx.site, v_characteristic_kind, v_characteristic_values));
    END IF;
    IF in_json ? '10' THEN
        out_json := CASE WHEN in_admit_only THEN v_context ELSE
            jsonb_build_object('11', coalesce(v_context -> 'characteristics', '[]'::jsonb)) ||
            CASE WHEN v_characteristic_scope IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('12',
                jsonb_build_object('type', v_characteristic_scope ->> 'kind_type',
                    'field', v_characteristic_scope ->> 'object_kind_id',
                    'matches', ARRAY(SELECT (m.field ->> 'object_field_id')::integer
                        FROM jsonb_array_elements(v_characteristic_scope -> 'matches') WITH ORDINALITY m(field, pos)
                        ORDER BY m.pos))) END END;
        RETURN;
    END IF;
    CALL a_list_compile_filter(v_context, in_json -> '3', v_plan, v_filter_sql);
    CALL a_list_compile_filter(v_context, coalesce(v_fixed_settings -> '5','{}'), v_plan, v_fixed_filter_sql);
    CALL a_list_compile_search(v_context, in_json -> '5', v_plan, v_search_sql);
    IF v_characteristic_kind IS NOT NULL THEN
        v_filter_sql := format('(%s) AND ((r).%I = ($2 ->> ''characteristic_kind'')::uuid)',
            v_filter_sql, v_characteristic_scope ->> 'object_kind');
        FOR v_characteristic_field IN SELECT jsonb_object_keys(v_characteristic_values) LOOP
            v_filter_sql := format('(%s) AND ((r).%I = ($2 -> ''characteristic_filters'' ->> %L)::uuid)',
                v_filter_sql, v_characteristic_field, v_characteristic_field);
        END LOOP;
    END IF;
    IF v_branch_mode = 1 THEN
        SELECT fm.field_name INTO v_is_group_field_name
        FROM a_type_field_map fm
        WHERE fm.owner_id = v_main_type_id AND fm.field_id = '-7' AND fm.field_typ = 's';
        -- Keep folders for navigation among items. A folders-only chooser filters the folders themselves.
        IF v_is_group_field_name IS NOT NULL AND v_filter_sql <> 'true'
           AND (in_json -> '13' ->> 'folders_and_items') IS DISTINCT FROM 'folders' THEN
            -- Folders kept solely for navigation must still qualify for the flat report.
            v_report_detail_filter := v_filter_sql;
            v_filter_sql := format('((r).%I OR (%s))', v_is_group_field_name, v_filter_sql);
        END IF;
    END IF;
    v_filter_sql := format('(%s) AND (%s) AND (%s)', v_filter_sql, v_fixed_filter_sql, v_search_sql);
    IF in_json ? '13' THEN
        IF v_main_ref_field_name IS NULL THEN RAISE EXCEPTION 'Folder choice requires a persistent main table'; END IF;
        SELECT * INTO STRICT hierarchy_plan FROM a_choice_hierarchy_plan(v_main_type_id,in_json->'13',true);
        v_filter_sql := format('(%s) AND (%s)',v_filter_sql,hierarchy_plan.predicate);
        v_request_bindings := v_request_bindings || hierarchy_plan.bindings;
    END IF;
    IF v_required_recorder THEN
        v_filter_sql := format('(%s) AND ((r).%I = ($2 ->> ''recorder'')::%I.%I)',
            v_filter_sql, v_recorder_field_name, current_schema(), v_recorder_type_name);
    END IF;
    CALL a_list_compile_order(v_context, in_json -> '4', v_plan, v_order_sql);
    v_requested_order_terms := v_plan -> 'order_terms';
    CALL a_list_compile_order(v_context, coalesce(v_fixed_settings -> '6','{}'), v_plan, v_fixed_order_sql);
    v_plan := jsonb_set(v_plan, '{order_terms}', v_requested_order_terms || (v_plan -> 'order_terms'));
    v_order_sql := concat_ws(', ',nullif(v_order_sql,''),nullif(v_fixed_order_sql,''));
    -- Filters, search and ordering resolve their paths against the published view.
    -- Ordinary grouping paths also contribute when their columns are hidden.
    IF v_interval_key IS NOT NULL THEN
        IF v_interval_key='auto' THEN
            SELECT v_key_fields || ARRAY(
                SELECT f.value->v_schema_item_field_name->>v_schema_field_field_name
                FROM jsonb_array_elements(v_view_fields) WITH ORDINALITY f(value,ordinal)
                WHERE f.ordinal::text IN (
                    SELECT col->>0 FROM jsonb_array_elements(v_request_columns) col
                    UNION ALL SELECT path::jsonb->>0 FROM jsonb_object_keys(v_plan->'paths') path
                    UNION ALL SELECT level->>0 FROM jsonb_array_elements(v_branch->'2') level
                              WHERE v_branch_mode=2
                )
            ) INTO v_interval_columns;
            SELECT CASE WHEN grains[1]='week' AND grains[2] IS NOT NULL THEN 'week_'||grains[2] ELSE grains[1] END
                INTO v_interval_grain
                FROM (SELECT array_agg(g ORDER BY n) AS grains
                      FROM unnest(ARRAY['second','minute','hour','day','week','ten_days','month','quarter','half_year','year'])
                           WITH ORDINALITY AS levels(g,n) WHERE g||'_period$'=ANY(v_interval_columns)) selected;
            v_interval_key := CASE WHEN 'rn$'=ANY(v_interval_columns) THEN 'auto_line' ELSE
                'auto'||coalesce('_'||v_interval_grain,'')||CASE WHEN 'recorder$'=ANY(v_interval_columns) THEN '_recorder' ELSE '' END END;
        END IF;
        v_virtual_plan_sql := v_published_source_sql::jsonb->>v_interval_key;
        IF v_virtual_plan_sql IS NULL THEN RAISE EXCEPTION 'Unpublished turnover interval %',v_interval_key; END IF;
        v_source_from_sql := format('(SELECT r.* FROM (%s) r%s) AS r',v_virtual_plan_sql,
            CASE WHEN cardinality(v_interval_filters)>0 THEN ' WHERE '||array_to_string(v_interval_filters,' AND ') ELSE '' END);
    END IF;
    FOREACH v_key_field IN ARRAY v_key_fields LOOP
        -- A validated ordinary scalar primary key is nonnullable. Canonical
        -- ASC uses its physical PK index; NULLS FIRST prevents that index scan.
        v_key_component_expr := CASE WHEN NOT v_custom_query AND v_key_type = 'field_value'
            THEN ' ASC' ELSE ' ASC NULLS FIRST' END;
        v_order_sql := concat_ws(', ', nullif(v_order_sql, ''), format('(r).%I%s', v_key_field, v_key_component_expr));
        v_plan := jsonb_set(v_plan, '{order_terms}', (v_plan -> 'order_terms') || jsonb_build_array(
            jsonb_build_object('expr', format('(r).%I', v_key_field), 'direction', v_key_component_expr, 'slot', 'key',
                'native_type', CASE WHEN NOT v_custom_query AND v_key_type = 'field_value'
                    AND v_key_field = v_main_ref_field_name THEN 'uuid' ELSE NULL END)));
    END LOOP;

    FOR v_column IN SELECT value FROM jsonb_array_elements(v_request_columns)
    LOOP
        IF v_column::text = ANY(v_seen_column_ids) THEN
            RAISE EXCEPTION 'Duplicate View column path';
        END IF;
        v_seen_column_ids := v_seen_column_ids || v_column::text;
        CALL a_list_resolve_path(v_context, v_column, v_plan, v_resolved);
        v_field_expr := v_resolved ->> 'expr';
        IF v_defer_page_payload THEN
            v_column_index := v_column_index + 1;
            v_base_payload_sql := v_base_payload_sql || format(', (%s) AS __c%s', v_field_expr, v_column_index);
            v_target_expr := format('__selected.__c%s', v_column_index);
        ELSE
            v_target_expr := v_field_expr;
        END IF;
        v_column_field_name := v_resolved ->> 'name';
        v_column_field_typ := (v_resolved ->> 'role')::a_attr_typ;
        v_column_field_type_id := v_resolved ->> 'type';
        v_column_field_type_t_typ := (v_resolved ->> 'storage')::a_t_typ;
        IF v_column_field_typ = 't' AND v_column_field_type_t_typ IN ('c', 's') THEN
            IF v_column_field_type_t_typ = 's' THEN
                SELECT tm.id, tm.type_name INTO v_raw_type
                  FROM a_type_map tm
                 WHERE tm.id = a_www_physical_type_id('2', right(v_column_field_type_id, 4))
                   AND tm.t_typ = 'r';
                IF NOT FOUND THEN
                    call a_log_error(result.msg, result.failed, 'View column raw composite metadata is unavailable');
                    RETURN;
                END IF;
                v_child_expr := a_conf_full_json_expr(
                    v_raw_type.id,
                    '((' || v_target_expr || ')[__u.__ordinality])::' || quote_ident(v_raw_type.type_name),
                    false);
            ELSE
                v_child_expr := a_conf_full_json_expr(
                    v_column_field_type_id,
                    '(' || v_target_expr || ')[__u.__ordinality]',
                    false);
            END IF;
            v_column_expr := format(
                'CASE WHEN %1$s IS NULL THEN NULL ELSE COALESCE((SELECT jsonb_agg(%2$s ORDER BY __u.__ordinality) FROM generate_subscripts(%1$s, 1) AS __u(__ordinality)), ''[]''::jsonb) END',
                v_target_expr, v_child_expr);
        ELSIF v_column_field_typ = 't' AND v_column_field_type_t_typ = 'f' THEN
            v_column_expr := format(
                $SQL$
                CASE
                    WHEN %1$s IS NULL THEN NULL
                    ELSE (
                        SELECT coalesce(jsonb_agg(
                            CASE
                                WHEN replace((__u.item)::text, '-', '') = %2$L THEN NULL
                                ELSE to_jsonb(__u.item)
                            END
                            ORDER BY __u.ordinality
                        ), '[]'::jsonb)
                        FROM unnest(%1$s) WITH ORDINALITY AS __u(item, ordinality)
                    )
                END
                $SQL$,
                v_target_expr,
                repeat('0', 28) || right(v_column_field_type_id, 4)
            );
        ELSIF v_column_field_typ = 't' AND v_column_field_type_t_typ = 'd' AND EXISTS (
            SELECT 1
            FROM a_type_map tm
            WHERE tm.id = v_column_field_type_id
              AND tm.t_typ = 'd'
              AND tm.type_name = 'sys_any_type_id'
        ) THEN
            v_column_expr := format(
                'a_pg_type_id_array_to_json((%s)::text[])',
                v_target_expr);
        ELSIF v_column_field_typ <> 't' AND v_column_field_type_t_typ IN ('c', 's') THEN
            IF v_column_field_type_t_typ = 's' THEN
                SELECT tm.id, tm.type_name INTO v_raw_type
                  FROM a_type_map tm
                 WHERE tm.id = a_www_physical_type_id('2', right(v_column_field_type_id, 4))
                   AND tm.t_typ = 'r';
                IF NOT FOUND THEN
                    call a_log_error(result.msg, result.failed, 'View column raw composite metadata is unavailable');
                    RETURN;
                END IF;
                v_child_expr := a_conf_full_json_expr(v_raw_type.id, '(' || v_target_expr || ')::' || quote_ident(v_raw_type.type_name), false);
            ELSE
                v_child_expr := a_conf_full_json_expr(v_column_field_type_id, v_target_expr, false);
            END IF;
            v_column_expr := format('CASE WHEN %1$s IS NULL THEN NULL ELSE %2$s END', v_target_expr, v_child_expr);
        ELSIF v_column_field_typ <> 't' AND v_column_field_type_t_typ = 'f' THEN
            v_column_expr := format('to_jsonb(%s)', v_target_expr);
        ELSIF v_column_field_typ = 'q' THEN
            IF NOT EXISTS (
                SELECT 1
                FROM a_type_map tm
                WHERE tm.id = v_column_field_type_id
                  AND tm.t_typ = 'd'
                  AND tm.type_name = 'sys_any_type_id'
            ) THEN
                call a_log_error(result.msg, result.failed,
                    'View type-token field does not use sys_any_type_id: ' || v_column_field_name);
                RETURN;
            END IF;
            v_column_expr := format('a_pg_type_id_to_json((%s)::text)', v_target_expr);
        ELSE
            v_column_expr := a_conf_scalar_json_expr(v_column_field_type_id, v_target_expr, v_column_field_typ = 't');
        END IF;
        -- Only published, resolved numeric paths can participate in a SUM.
        -- Export aggregates the exact JSON numbers sent to the client in the same statement.
        IF v_report -> cardinality(v_seen_column_ids) = 'true'::jsonb THEN
            IF v_column_field_typ = 't' OR NOT EXISTS (
                SELECT FROM a_type_map WHERE id = v_column_field_type_id AND typ = 'md_number'
            ) THEN
                RAISE EXCEPTION 'View SUM requires a numeric scalar';
            END IF;
            -- Custom views already carry native values in __base. For a
            -- standard list project just the measures next to the native keys.
            IF in_json ? '6' AND v_branch IS NULL AND NOT v_defer_page_payload THEN
                v_base_payload_sql := v_base_payload_sql || format(', (%s) AS __c%s',
                    v_field_expr, cardinality(v_seen_column_ids));
            END IF;
            v_sums := array_append(v_sums, format('coalesce(sum((%s)::numeric),0)',
                CASE WHEN v_export THEN format('data_value ->> %s', cardinality(v_seen_column_ids) + 1)
                     WHEN in_json ? '6' AND v_branch IS NULL THEN format('b.__c%s', cardinality(v_seen_column_ids))
                     ELSE v_field_expr END));
        END IF;
        v_projection_select_args := array_append(v_projection_select_args, v_column_expr);
        -- Scalar domains contain no references. Do not copy their JSON into
        -- the presentation source for every row of a large export.
        IF v_export AND v_column_field_type_t_typ = 'd' THEN CONTINUE; END IF;
        v_source_select_args := array_append(v_source_select_args, format(
            'jsonb_build_array(%L, %s, %s)',
            v_column_field_type_id,
            CASE WHEN v_column_field_typ = 't' THEN 'true' ELSE 'false' END,
            v_column_expr
        ));
    END LOOP;
    v_data_expr := a_conf_json_projection(ARRAY['0',
        CASE WHEN v_defer_page_payload THEN '__selected.key_value' ELSE v_row_key_expr END]
        || v_projection_select_args);
    v_source_expr := a_conf_json_projection(v_source_select_args);
    v_sums_expr := a_conf_json_projection(v_sums);

    IF v_branch IS NOT NULL THEN
        IF v_report IS NOT NULL AND in_json ? '6' THEN
            -- A branch only displays a subset of the qualifying detail rows.
            -- Share the filtered relation before applying its parent/group scope.
            v_report_ctes := format(
                '__report_source AS MATERIALIZED (SELECT r.* FROM %1$s %2$s WHERE %3$s),
                 __report_totals AS (SELECT jsonb_build_array(count(*), %4$s) AS totals
                     FROM __report_source AS r %2$s WHERE %5$s), ',
                v_source_from_sql, v_plan ->> 'joins', v_filter_sql, v_sums_expr, v_report_detail_filter);
            v_source_from_sql := '__report_source AS r';
            v_filter_sql := 'true';
        END IF;
        IF v_branch_mode = 1 THEN
            IF v_main_type_id IS NULL OR v_main_ref_field_name IS NULL
               OR NOT v_custom_query AND v_source_relation_oid IS DISTINCT FROM v_main_relation_oid
               OR jsonb_array_length(v_branch -> '2') <> 0
               OR jsonb_typeof(v_branch -> '3') NOT IN ('null', 'string') THEN
                RAISE EXCEPTION 'Source-tree branch requires a persistent main source and no ordinary grouping';
            END IF;
            SELECT fm.field_name, fm.field_type_id
              INTO v_parent_field_name, v_parent_type_id
              FROM a_type_field_map fm
             WHERE fm.owner_id = v_main_type_id AND fm.field_id = '-6'
               AND fm.field_typ = 's' AND fm.field_type_t_typ = 'f';
            IF v_parent_field_name IS NULL
               OR right(v_parent_type_id, 4) <> right(v_main_type_id, 4) THEN
                RAISE EXCEPTION 'Source-tree branch requires the published standard parent$ field';
            END IF;
            IF v_custom_query AND NOT EXISTS (
                SELECT 1 FROM pg_attribute parent_attribute
                JOIN pg_attribute main_parent ON main_parent.attrelid = v_main_relation_oid
                    AND main_parent.attname = v_parent_field_name
                WHERE parent_attribute.attrelid = v_source_relation_oid
                  AND parent_attribute.attname = v_parent_field_name
                  AND parent_attribute.atttypid = main_parent.atttypid
            ) THEN
                RAISE EXCEPTION 'Custom-query source tree needs a typed main parent$ result column';
            END IF;
            IF v_custom_query AND v_is_group_field_name IS NOT NULL AND NOT EXISTS (
                SELECT 1 FROM pg_attribute group_attribute
                JOIN pg_attribute main_group ON main_group.attrelid = v_main_relation_oid
                    AND main_group.attname = v_is_group_field_name
                WHERE group_attribute.attrelid = v_source_relation_oid
                  AND group_attribute.attname = v_is_group_field_name
                  AND group_attribute.atttypid = main_group.atttypid
            ) THEN
                RAISE EXCEPTION 'Custom-query source tree needs a typed main is_group$ result column';
            END IF;
            IF jsonb_typeof(v_branch -> '3') = 'string' THEN
                BEGIN
                    v_branch_parent := (v_branch ->> '3')::uuid;
                EXCEPTION WHEN invalid_text_representation THEN
                    RAISE EXCEPTION 'Source-tree parent must be a typed reference';
                END;
                IF a_www_persistent_type_id(v_branch_parent) <> v_main_type_id
                   OR v_branch_parent::text LIKE '00000000-0000-0000-0000-00000000%' THEN
                    RAISE EXCEPTION 'Source-tree parent has an invalid main-source identity';
                END IF;
                v_branch_filter_sql := format('(%s) AND ((r).%I = %L::uuid) AND EXISTS (
                    SELECT 1 FROM %I.%I AS __parent
                    WHERE (__parent).%I = %L::uuid%s)',
                    v_filter_sql, v_parent_field_name, v_branch_parent,
                    current_schema(), v_main_table_name, v_main_ref_field_name,
                    v_branch_parent, CASE WHEN v_is_group_field_name IS NULL THEN ''
                        ELSE format(' AND (__parent).%I = true', v_is_group_field_name) END);
            ELSE
                IF NOT v_custom_query THEN
                    SELECT a.attnotnull AND NOT EXISTS (
                        SELECT 1 FROM pg_constraint c
                         WHERE c.conrelid = a.attrelid
                           AND c.contype = 'n'
                           AND c.conkey = ARRAY[a.attnum]
                           AND (NOT c.convalidated OR c.connoinherit)
                    )
                      INTO v_parent_is_not_null
                      FROM pg_attribute a
                     WHERE a.attrelid = v_main_relation_oid
                       AND a.attname = v_parent_field_name
                       AND a.attnum > 0
                       AND NOT a.attisdropped;
                ELSIF v_source_kind = 'view' THEN
                    v_parent_is_not_null := (v_parent_field_name = ANY(v_published_nonnull_columns));
                ELSE
                    v_parent_is_not_null := false;
                END IF;
                IF coalesce(v_parent_is_not_null, false) THEN
                    v_branch_filter_sql := format('(%s) AND ((r).%I = %L::uuid)',
                        v_filter_sql, v_parent_field_name,
                        '00000000-0000-0000-0000-00000000' || right(v_main_type_id, 4));
                ELSE
                    v_branch_filter_sql := format('(%s) AND ((r).%I IS NULL OR (r).%I = %L::uuid)',
                        v_filter_sql, v_parent_field_name, v_parent_field_name,
                        '00000000-0000-0000-0000-00000000' || right(v_main_type_id, 4));
                END IF;
            END IF;
            -- Both the sibling rows and the expandable-child probe run in the
            -- same low-authority statement. The inner qualifier is the complete
            -- request filter/search, not a physical-table child count.
            v_branch_has_children_expr := format('(%sEXISTS (
                SELECT 1 FROM (
                    SELECT (r).%I AS parent_value
                    FROM %s %s WHERE %s
                ) AS __children WHERE __children.parent_value = (r).%I))',
                CASE WHEN v_is_group_field_name IS NULL THEN ''
                    ELSE format('(r).%I = true AND ', v_is_group_field_name) END,
                v_parent_field_name,
                v_source_from_sql, v_plan ->> 'joins',
                v_filter_sql, v_main_ref_field_name);
            IF v_defer_page_payload THEN
                IF v_is_group_field_name IS NOT NULL THEN
                    v_base_payload_sql := v_base_payload_sql || format(', (r).%I AS __row_is_group', v_is_group_field_name);
                END IF;
                v_page_has_children_expr := format('(%sEXISTS (
                    SELECT 1 FROM (
                        SELECT (r).%I AS parent_value
                        FROM %s %s WHERE %s
                    ) AS __children WHERE __children.parent_value = __selected.__row_ref))',
                    CASE WHEN v_is_group_field_name IS NULL THEN ''
                        ELSE '__selected.__row_is_group = true AND ' END,
                    v_parent_field_name,
                    v_source_from_sql, v_plan ->> 'joins',
                    v_filter_sql);
                v_branch_data_expr := format('jsonb_build_array(1, __selected.key_value, %s, %s)',
                    v_page_has_children_expr, a_conf_json_projection(v_projection_select_args));
            ELSE
                v_branch_data_expr := format('jsonb_build_array(1, %s, %s, %s)',
                    v_row_key_expr, v_branch_has_children_expr, a_conf_json_projection(v_projection_select_args));
            END IF;
        ELSE
            IF v_main_type_id IS NULL AND v_source_kind <> 'register_virtual'
               OR jsonb_typeof(v_branch -> '3') IS DISTINCT FROM 'array'
               OR jsonb_array_length(v_branch -> '2') NOT BETWEEN 1 AND 16 THEN
                RAISE EXCEPTION 'Grouped branch requires a published main or register virtual source and active ordinary fields';
            END IF;
            v_group_prefix := v_branch -> '3';
            IF jsonb_array_length(v_group_prefix) > jsonb_array_length(v_branch -> '2') THEN
                RAISE EXCEPTION 'Group prefix exceeds the active level count';
            END IF;
            FOR v_group_level IN SELECT value FROM jsonb_array_elements(v_branch -> '2') LOOP
                IF v_group_level::text = ANY(v_seen_group_paths) THEN
                    RAISE EXCEPTION 'Duplicate ordinary grouping path';
                END IF;
                v_seen_group_paths := v_seen_group_paths || v_group_level::text;
                CALL a_list_resolve_path(v_context, v_group_level, v_plan, v_group_field);
                v_group_value_plan := a_list_value(v_group_field);
                v_group_presentation_plan := '{"joins":"","paths":{},"join_keys":{}}'::jsonb;
                IF v_group_field ->> 'role' NOT IN ('a', 'd', 'r', 's', 'f', 'u') THEN
                    RAISE EXCEPTION 'Ordinary grouping requires a published comparable scalar or reference field';
                END IF;
                IF (v_group_value_plan ->> 'native')::boolean THEN
                    v_group_family := v_group_value_plan #>> '{allowed,0}';
                    IF v_group_family = 'n' THEN
                        v_group_norm_expr := format('to_jsonb(trim_scale((%s)::numeric)::text)',
                            v_group_value_plan ->> v_group_family);
                        v_group_sort_expr := '((g).value_key #>> ''{}'')::numeric';
                    ELSE
                        v_group_norm_expr := format('to_jsonb((%s))', coalesce(v_group_value_plan ->> 'uuid', v_group_value_plan ->> v_group_family));
                        v_group_sort_expr := '(g).value_key';
                    END IF;
                    IF v_group_family = 'r' THEN
                        -- A reference identity has one RLS-visible caption in
                        -- this statement. Resolve it after identity aggregation,
                        -- rather than formatting the same caption for every row.
                        CALL a_list_reference_path(v_context,
                            v_group_field || jsonb_build_object('expr', '(__group_values).value_key'),
                            '[-18]'::jsonb, v_group_presentation_plan, v_group_presentation_field);
                        v_group_caption_expr := v_group_presentation_field ->> 'expr';
                        v_group_sort_expr := a_list_text_expr('(g).caption');
                    ELSE
                        v_group_caption_expr := a_list_group_caption(v_group_field ->> 'type',v_group_field ->> 'expr');
                        IF v_group_family = 's' THEN v_group_sort_expr := a_list_text_expr('(g).caption'); END IF;
                    END IF;
                ELSE
                    v_group_slots := ARRAY[]::text[];
                    FOREACH v_group_family IN ARRAY ARRAY['b','n','t','s','r'] LOOP
                        v_group_slots := v_group_slots || CASE WHEN v_group_value_plan ? v_group_family
                            THEN CASE WHEN v_group_family = 'n'
                                THEN format('to_jsonb(trim_scale((%s)::numeric)::text)',
                                    v_group_value_plan ->> v_group_family)
                                ELSE format('to_jsonb((%s))', CASE WHEN v_group_family = 's' AND v_group_value_plan ? 'uuid'
                                    THEN v_group_value_plan ->> 'uuid' ELSE v_group_value_plan ->> v_group_family END) END
                            ELSE 'NULL::jsonb' END;
                    END LOOP;
                    v_group_norm_expr := format('CASE WHEN (%1$s) IS NULL THEN NULL ELSE jsonb_build_array(%1$s, %2$s) END',
                        v_group_value_plan ->> 'rank', array_to_string(v_group_slots, ', '));
                    v_group_sort_expr := 'CASE WHEN (g).value_key ->> 0 IN (''4'',''5'') ' ||
                        'THEN jsonb_build_array((g).value_key -> 0, NULL, NULL, NULL, NULL, NULL) ' ||
                        'WHEN jsonb_typeof((g).value_key -> 2) = ''string'' ' ||
                        'THEN jsonb_set((g).value_key, ''{2}'', to_jsonb(((g).value_key ->> 2)::numeric)) ' ||
                        'ELSE (g).value_key END';
                    SELECT format('CASE (%s) WHEN 0 THEN NULL::text %s ELSE NULL::text END', v_group_value_plan ->> 'rank',
                        string_agg(format('WHEN %s THEN %s',array_position(ARRAY['b','n','t','s'],f.field_id),
                            a_list_group_caption(f.field_type_id,format('(%s).%I',v_group_field ->> 'expr',f.field_name))), ' ' ORDER BY f.attnum))
                        INTO v_group_caption_expr FROM a_type_field_map f
                        WHERE f.owner_id=v_group_field ->> 'type' AND f.field_id IN ('b','n','t','s');
                    IF v_group_value_plan ? 'r' AND EXISTS (
                        SELECT FROM a_type_field_map slot JOIN a_type_map refs ON refs.id = slot.field_type_id
                        JOIN a_type_map target ON target.id = ANY(refs.reference_type_ids)
                        WHERE slot.owner_id = v_group_field ->> 'type' AND slot.field_id = 'r' AND ctx.site = ANY(target.sites)
                    ) THEN
                        CALL a_list_reference_path(v_context, v_group_field, '[-18]'::jsonb, v_plan, v_group_presentation_field);
                        v_group_caption_expr := format('CASE WHEN (%s)=5 THEN (%s)::text ELSE (%s) END',
                            v_group_value_plan ->> 'rank', v_group_presentation_field ->> 'expr', v_group_caption_expr);
                    END IF;
                END IF;
                v_group_levels := v_group_levels || jsonb_build_array(jsonb_build_object(
                    'path', v_group_level, 'type', v_group_field ->> 'type',
                    'norm', v_group_norm_expr, 'sort', v_group_sort_expr, 'caption', v_group_caption_expr,
                    'native_ref', CASE WHEN (v_group_value_plan ->> 'native')::boolean
                        AND v_group_value_plan -> 'allowed' = '["r"]'::jsonb THEN v_group_value_plan ->> 'r' END,
                    'value', v_group_value_plan,
                    'caption_joins', v_group_presentation_plan ->> 'joins'));
            END LOOP;
            v_group_filter_sql := v_filter_sql;
            FOR v_group_index IN 0..jsonb_array_length(v_group_prefix) - 1 LOOP
                v_group_part := v_group_prefix -> v_group_index;
                IF jsonb_typeof(v_group_part) IS DISTINCT FROM 'array'
                   OR jsonb_array_length(v_group_part) <> 3
                   OR v_group_part -> 0 IS DISTINCT FROM v_group_levels -> v_group_index -> 'path'
                   OR jsonb_typeof(v_group_part -> 1) IS DISTINCT FROM 'string'
                   OR v_group_part ->> 1 IS DISTINCT FROM v_group_levels -> v_group_index ->> 'type'
                   OR jsonb_typeof(v_group_part -> 2) NOT IN ('null', 'string', 'number', 'boolean', 'array') THEN
                    RAISE EXCEPTION 'Invalid typed ordinary group prefix';
                END IF;
                v_group_value_plan := v_group_levels -> v_group_index -> 'value';
                IF v_group_levels -> v_group_index ->> 'native_ref' IS NOT NULL THEN
                    -- Group identity is transported as JSON, but the predicate
                    -- must retain the native indexed reference expression.
                    -- The normal literal compiler validates its metadata domain.
                    IF jsonb_typeof(v_group_part -> 2) = 'null' THEN
                        v_group_filter_sql := format('(%s) AND ((%s) IS NULL)',
                            v_group_filter_sql, v_group_value_plan ->> 'r');
                    ELSE
                        v_group_filter_sql := format('(%s) AND (%s)', v_group_filter_sql,
                            a_list_compare(v_group_value_plan,
                                a_list_literal(v_group_value_plan, jsonb_build_array(0, v_group_part -> 2)), '='));
                    END IF;
                ELSIF jsonb_typeof(v_group_part -> 2) = 'null' THEN
                    v_group_norm_expr := v_group_value_plan #>> '{field,expr}';
                    -- PostgreSQL's row IS NULL also matches an existing composite with every slot empty.
                    v_group_filter_sql := format('(%s) AND ((%s) %s)',
                        v_group_filter_sql, v_group_norm_expr,
                        CASE WHEN (v_group_value_plan ->> 'native')::boolean THEN 'IS NULL' ELSE 'IS NOT DISTINCT FROM NULL' END);
                ELSE
                    v_group_norm_expr := v_group_levels -> v_group_index ->> 'norm';
                    v_group_filter_sql := format('(%s) AND ((%s) IS NOT DISTINCT FROM %L::jsonb)',
                        v_group_filter_sql, v_group_norm_expr, (v_group_part -> 2)::text);
                END IF;
            END LOOP;
            IF jsonb_array_length(v_group_prefix) = jsonb_array_length(v_group_levels) THEN
                -- At a complete group path, the ordinary detail key and order
                -- remain exactly the published flat result's key and order.
                v_branch_filter_sql := v_group_filter_sql;
                v_branch_data_expr := format('jsonb_build_array(1, %s, false, %s)',
                    CASE WHEN v_defer_page_payload THEN '__selected.key_value' ELSE v_row_key_expr END,
                    a_conf_json_projection(v_projection_select_args));
            ELSE
                v_defer_page_payload := false;
                v_group_index := jsonb_array_length(v_group_prefix);
                v_group_norm_expr := v_group_levels -> v_group_index ->> 'norm';
                v_group_sort_expr := v_group_levels -> v_group_index ->> 'sort';
                v_group_caption_expr := v_group_levels -> v_group_index ->> 'caption';
                v_group_type_id := v_group_levels -> v_group_index ->> 'type';
                IF v_group_levels -> v_group_index ->> 'native_ref' IS NOT NULL THEN
                    v_branch_from := format('(SELECT to_jsonb((__group_values).value_key) AS value_key,
                        coalesce((%s)::text, %L) AS caption FROM (
                            SELECT (%s) AS value_key FROM %s %s WHERE %s GROUP BY (%s)
                        ) AS __group_values %s) AS g',
                        v_group_caption_expr, '',
                        v_group_levels -> v_group_index ->> 'native_ref',
                        v_source_from_sql, v_plan ->> 'joins', v_group_filter_sql,
                        v_group_levels -> v_group_index ->> 'native_ref',
                        v_group_levels -> v_group_index ->> 'caption_joins');
                ELSE
                    v_branch_from := format('(SELECT %s AS value_key,
                        coalesce(min((%s)::text COLLATE "C"), %L) AS caption
                        FROM %s %s WHERE %s GROUP BY %s) AS g',
                        v_group_norm_expr, v_group_caption_expr, '',
                        v_source_from_sql, v_plan ->> 'joins',
                        v_group_filter_sql, v_group_norm_expr);
                END IF;
                v_branch_key_expr := format('(%L::jsonb || jsonb_build_array(
                    jsonb_build_array(%L::jsonb, %L, to_jsonb((g).value_key))))',
                    v_group_prefix::text, (v_branch -> '2' -> v_group_index)::text, v_group_type_id);
                v_group_null_values_expr := a_conf_json_projection(
                    array_fill('NULL'::text, ARRAY[jsonb_array_length(v_request_columns)]));
                v_branch_data_expr := format('jsonb_build_array(2, %s, true, %s, (g).caption)',
                    v_branch_key_expr, v_group_null_values_expr);
                v_branch_source_expr := 'jsonb_build_array()';
                v_branch_valid_expr := 'true';
                v_branch_filter_sql := 'true';
                v_branch_order_terms := jsonb_build_array(jsonb_build_object('expr', v_group_sort_expr, 'direction', ' ASC NULLS FIRST'));
                IF NOT (v_group_levels -> v_group_index #>> '{value,native}')::boolean THEN
                    v_branch_order_terms := v_branch_order_terms || jsonb_build_object('expr',
                        a_list_text_expr('CASE WHEN (g).value_key ->> 0 IN (''4'',''5'') THEN (g).caption END'), 'direction', ' ASC NULLS FIRST');
                END IF;
                v_branch_order_terms := v_branch_order_terms || jsonb_build_object('expr','(g).value_key','direction',' ASC NULLS FIRST');
                v_branch_unique_ref := false;
            END IF;
        END IF;
    END IF;

    IF v_expansion_rows IS NOT NULL THEN
        FOR v_expansion_node IN SELECT value FROM jsonb_array_elements(v_expansion_rows || coalesce(v_branch -> '8', '[]'::jsonb)) LOOP
            IF v_branch_mode = 1 THEN
                IF jsonb_typeof(v_expansion_node) IS DISTINCT FROM 'string' THEN
                    RAISE EXCEPTION 'Source-tree expansion key must be a reference';
                END IF;
                IF a_www_persistent_type_id((v_expansion_node #>> '{}')::uuid) <> v_main_type_id
                   OR v_expansion_node #>> '{}' LIKE '00000000-0000-0000-0000-00000000%' THEN
                    RAISE EXCEPTION 'Invalid source-tree expansion key type';
                END IF;
            ELSE
                IF jsonb_typeof(v_expansion_node) IS DISTINCT FROM 'array'
                   OR jsonb_array_length(v_expansion_node) NOT BETWEEN 1 AND jsonb_array_length(v_group_levels) THEN
                    RAISE EXCEPTION 'Invalid ordinary-group expansion key';
                END IF;
                FOR v_expansion_index IN 0..jsonb_array_length(v_expansion_node) - 1 LOOP
                    v_group_part := v_expansion_node -> v_expansion_index;
                    IF jsonb_typeof(v_group_part) IS DISTINCT FROM 'array' OR jsonb_array_length(v_group_part) <> 3
                       OR v_group_part -> 0 IS DISTINCT FROM v_group_levels -> v_expansion_index -> 'path'
                       OR v_group_part -> 1 IS DISTINCT FROM v_group_levels -> v_expansion_index -> 'type'
                       OR jsonb_typeof(v_group_part -> 2) NOT IN ('null','string','number','boolean','array') THEN
                        RAISE EXCEPTION 'Invalid typed ordinary-group expansion key';
                    END IF;
                END LOOP;
            END IF;
        END LOOP;
        IF coalesce(jsonb_array_length(v_branch -> '8'), 0) = 0
           OR (v_branch_mode = 2 AND v_branch_from IS NULL) THEN
            v_branch_retention_expr := 'false';
        ELSE
            -- Check the small retained and toggled key sets before probing
            -- v_branch_has_children_expr so non-retained rows never trigger it.
            v_branch_retention_expr := format('CASE WHEN EXISTS (
                SELECT 1 FROM jsonb_array_elements(%L::jsonb) AS retained(value) WHERE value = %s
            ) AND (%L::boolean <> EXISTS (
                SELECT 1 FROM jsonb_array_elements(%L::jsonb) AS toggled(value) WHERE value = %s
            )) THEN (%s) ELSE false END',
                coalesce(v_branch -> '8', '[]'::jsonb)::text, coalesce(v_branch_key_expr, v_row_key_expr),
                v_initial_level = -1 OR v_initial_level = 1 AND
                    CASE WHEN v_branch_mode = 1 THEN v_branch_parent IS NULL ELSE jsonb_array_length(v_group_prefix) = 0 END,
                v_expansion_rows::text, coalesce(v_branch_key_expr, v_row_key_expr),
                CASE WHEN v_branch_mode = 1 THEN v_branch_has_children_expr
                     ELSE 'true' END);
        END IF;
    END IF;

    IF in_admit_only THEN out_json := v_context; RETURN; END IF;

    IF v_branch ? '4' THEN
        IF jsonb_typeof(v_branch -> '4') = 'null' THEN
            out_json := jsonb_build_object('1', '[]'::jsonb, '2', '[]'::jsonb, '5', NULL,
                '6', v_expansion_rows, '7', v_initial_level);
            RETURN;
        END IF;
        IF v_main_ref_field_name IS NOT NULL AND jsonb_typeof(v_branch -> '4') = 'string' THEN
            BEGIN
                v_focus_ref := (v_branch ->> '4')::uuid;
            EXCEPTION WHEN invalid_text_representation THEN
                RAISE EXCEPTION 'Branch focus must be a typed main-table reference';
            END;
            IF a_www_persistent_type_id(v_focus_ref) <> v_main_type_id
               OR v_focus_ref::text LIKE '00000000-0000-0000-0000-00000000%' THEN
                RAISE EXCEPTION 'Branch focus has an invalid main-table identity';
            END IF;
            v_focus_match := format('((r).%I)::uuid = $1', v_main_ref_field_name);
        ELSIF v_branch_mode = 2 AND v_main_type_id IS NOT NULL AND v_main_ref_field_name IS NULL
            AND v_key_type = 'row_key' AND jsonb_typeof(v_branch -> '4') = 'array' THEN
            IF jsonb_array_length(v_branch -> '4') <> cardinality(v_key_fields) OR EXISTS (
                SELECT FROM jsonb_array_elements(v_branch -> '4') part
                 WHERE jsonb_typeof(part) NOT IN ('string', 'number', 'boolean')
            ) THEN RAISE EXCEPTION 'Invalid grouped main-table key'; END IF;
            SELECT string_agg(format('(r).%I = %L::%s', k.field, v_branch -> '4' ->> (k.pos::int - 1),
                        a.atttypid::regtype), ' AND ' ORDER BY k.pos)
              INTO v_focus_match
              FROM unnest(v_key_fields) WITH ORDINALITY k(field, pos)
              JOIN pg_attribute a ON a.attrelid = v_main_relation_oid AND a.attname = k.field AND NOT a.attisdropped;
        ELSE
            RAISE EXCEPTION 'Branch focus has an invalid main-table identity';
        END IF;
        IF v_branch_mode = 1 THEN
            v_focus_sql := format($focus$
                WITH RECURSIVE qualified AS NOT MATERIALIZED (
                    SELECT ((r).%1$I)::uuid AS ref, ((r).%2$I)::uuid AS parent,
                           %3$s AS is_group
                      FROM %4$s %5$s WHERE %6$s
                ), chain AS (
                    SELECT q.ref, q.parent, q.is_group, 0 AS depth, ARRAY[q.ref] AS seen
                      FROM qualified q WHERE q.ref = $1
                    UNION ALL
                    SELECT q.ref, q.parent, q.is_group, c.depth + 1, c.seen || q.ref
                      FROM chain c JOIN qualified q ON q.ref = c.parent
                     WHERE c.depth < 63 AND NOT q.ref = ANY(c.seen)
                ), valid AS (
                    SELECT (SELECT count(*) FROM chain WHERE depth = 0) = 1
                       AND NOT EXISTS (SELECT 1 FROM chain GROUP BY depth HAVING count(*) <> 1)
                       AND NOT EXISTS (SELECT 1 FROM chain WHERE depth > 0 AND NOT is_group)
                       AND EXISTS (
                           SELECT 1 FROM chain
                            WHERE depth = (SELECT max(depth) FROM chain)
                              AND (parent IS NULL OR parent = %7$L::uuid)
                       ) AS ok
                )
                SELECT CASE WHEN ok THEN 1 ELSE 0 END::integer,
                       CASE WHEN ok THEN (SELECT jsonb_agg(ref::text ORDER BY depth DESC) FROM chain)
                            ELSE NULL::jsonb END
                  FROM valid
            $focus$, v_main_ref_field_name, v_parent_field_name,
                CASE WHEN v_is_group_field_name IS NULL THEN 'true'
                    ELSE format('((r).%I)::boolean', v_is_group_field_name) END,
                v_source_from_sql, v_plan ->> 'joins', v_filter_sql,
                '00000000-0000-0000-0000-00000000' || right(v_main_type_id, 4));
        ELSE
            FOR v_group_level IN SELECT value FROM jsonb_array_elements(v_group_levels) LOOP
                v_focus_parts := array_append(v_focus_parts, format(
                    'jsonb_build_array(%L::jsonb, %L, %s)',
                    (v_group_level -> 'path')::text, v_group_level ->> 'type',
                    v_group_level ->> 'norm'));
            END LOOP;
            v_focus_sql := format($focus$
                SELECT count(*)::integer,
                       CASE WHEN count(*) = 1 THEN (jsonb_agg(path) -> 0) ELSE NULL::jsonb END
                  FROM (
                    SELECT %1$s AS path
                      FROM %2$s %3$s
                     WHERE (%4$s) AND (%5$s)
                     LIMIT 2
                  ) AS focus
            $focus$, a_conf_json_projection(v_focus_parts), v_source_from_sql, v_plan ->> 'joins',
                v_filter_sql, v_focus_match);
        END IF;
        SELECT executed.row_count, executed.rows INTO v_row_count, v_focus_path
          FROM a_execute_rls_list_query(v_focus_sql, v_focus_ref, current_schema(),
              v_request_bindings) AS executed;
        IF v_row_count > 1 THEN RAISE EXCEPTION 'Branch focus has a duplicated main-table key'; END IF;
        out_json := jsonb_build_object('1', '[]'::jsonb, '2', '[]'::jsonb, '5', v_focus_path);
        IF v_expansion_rows IS NOT NULL THEN
            -- The server opens the current row's actual ancestors. One toggle
            -- collection is interpreted relative to the supplied initial level.
            FOR v_expansion_index IN 0..coalesce(jsonb_array_length(v_focus_path), 0) -
                CASE WHEN v_branch_mode = 1 THEN 2 ELSE 1 END LOOP
                IF v_branch_mode = 1 THEN
                    v_expansion_node := v_focus_path -> v_expansion_index;
                ELSE
                    SELECT jsonb_agg(value ORDER BY ordinality) INTO v_expansion_node
                      FROM jsonb_array_elements(v_focus_path) WITH ORDINALITY
                     WHERE ordinality <= v_expansion_index + 1;
                END IF;
                SELECT coalesce(jsonb_agg(value ORDER BY ordinality), '[]'::jsonb) INTO v_expansion_rows
                  FROM jsonb_array_elements(v_expansion_rows) WITH ORDINALITY WHERE value <> v_expansion_node;
                IF NOT (v_initial_level = -1 OR v_initial_level = 1 AND v_expansion_index = 0) THEN
                    v_expansion_rows := v_expansion_rows || jsonb_build_array(v_expansion_node);
                END IF;
            END LOOP;
            out_json := out_json || jsonb_build_object('6', v_expansion_rows, '7', v_initial_level);
        END IF;
        IF v_open_size IS NOT NULL THEN
            v_open_count := CASE WHEN v_focus_path IS NULL OR v_focus_path = 'null'::jsonb THEN 1
                ELSE jsonb_array_length(v_focus_path) + CASE WHEN v_branch_mode = 2 THEN 1 ELSE 0 END END;
            -- Bound the combined visible payload, not just each individual window.
            v_open_size := least(v_open_size, 1000 / v_open_count);
            v_open_scope := CASE WHEN v_branch_mode = 1 THEN 'null'::jsonb ELSE '[]'::jsonb END;
            FOR v_open_index IN 0..v_open_count - 1 LOOP
                IF v_focus_path IS NULL OR v_focus_path = 'null'::jsonb THEN
                    v_open_anchor := NULL;
                ELSIF v_branch_mode = 1 THEN
                    v_open_anchor := v_focus_path -> v_open_index;
                ELSIF v_open_index = v_open_count - 1 THEN
                    v_open_anchor := v_branch -> '4';
                ELSE
                    SELECT jsonb_agg(value ORDER BY ordinality) INTO v_open_anchor
                      FROM jsonb_array_elements(v_focus_path) WITH ORDINALITY
                     WHERE ordinality <= v_open_index + 1;
                END IF;
                v_open_request := (in_json - '7') || jsonb_build_object(
                    '7', (v_branch - '4' - '7') || jsonb_build_object('3', v_open_scope, '5', v_expansion_rows),
                    '6', CASE WHEN v_open_anchor IS NULL THEN
                        jsonb_build_object('1', '00000000-0000-0000-0000-00000006fa6a', '4', v_open_size)
                    ELSE jsonb_build_object('1', '00000000-0000-0000-0000-00000003fa6a',
                        '2', v_open_anchor, '4', v_open_size, '5', (v_open_size - 1) / 2) END);
                v_open_response := NULL;
                -- Reuse the full published-source, projection, filter and RLS boundary.
                -- The nested request has no opening marker and cannot recurse again.
                CALL a_call_www_view_query(ctx, result, v_open_request, v_open_response);
                IF result.failed THEN RAISE EXCEPTION 'Opening branch window failed'; END IF;
                v_open_windows := v_open_windows || jsonb_build_array(v_open_response);
                v_open_scope := v_open_anchor;
            END LOOP;
            out_json := out_json || jsonb_build_object('8', v_open_windows);
        END IF;
        PERFORM a_event_log_emit(ctx, '_$Access$_.Access',
            ('00000000-0000-0000-0000-00000000' || right(v_main_type_id, 4))::uuid,
            'View focus path request completed');
        RETURN;
    END IF;

    IF in_json ? '6' THEN
        IF in_json -> '6' ? '2' AND v_main_ref_field_name IS NOT NULL
            AND (v_branch_mode IS DISTINCT FROM 2 OR v_branch_from IS NULL) AND
            a_www_persistent_type_id((in_json -> '6' ->> '2')::uuid) <> v_main_type_id THEN
            RAISE EXCEPTION 'Window anchor has an invalid main-table type';
        END IF;
        IF in_json -> '6' ? '2' AND v_key_type = 'row_key'
            AND (v_branch_mode IS DISTINCT FROM 2 OR v_branch_from IS NULL) AND
            (jsonb_typeof(in_json -> '6' -> '2') <> 'array' OR
             jsonb_array_length(in_json -> '6' -> '2') <> cardinality(v_key_fields)) THEN
            RAISE EXCEPTION 'Window anchor has an invalid composite key';
        END IF;
        SELECT executed.row_count, executed.rows INTO v_row_count, v_rows
        FROM a_execute_rls_list_query(a_list_window_query_expanded(in_json -> '6',
            coalesce(v_branch_from, format('%s %s', v_source_from_sql, v_plan ->> 'joins')),
            coalesce(v_branch_filter_sql, v_filter_sql), coalesce(v_branch_key_expr, v_row_key_expr),
            coalesce(v_branch_key_expr, v_row_key_expr), coalesce(v_branch_valid_expr, v_row_key_valid_expr),
            CASE WHEN v_defer_page_payload THEN 'NULL::jsonb' ELSE coalesce(v_branch_data_expr, v_data_expr) END,
            CASE WHEN v_defer_page_payload THEN 'NULL::jsonb' ELSE coalesce(v_branch_source_expr, v_source_expr) END,
            coalesce(v_branch_order_terms, v_plan -> 'order_terms'),
            coalesce(v_branch_unique_ref, NOT v_custom_query), v_branch_retention_expr,
            (v_custom_query AND (
                v_source_kind = 'register_virtual'
                OR v_has_register_functions
                OR v_branch_mode = 1
                OR v_branch_retention_expr <> 'false'
            ))
            OR (v_branch_mode = 2 AND v_branch_from IS NOT NULL)
            OR v_search_sql <> 'true',
            CASE WHEN v_defer_page_payload OR (v_report IS NOT NULL AND v_branch IS NULL) THEN v_base_payload_sql END,
            CASE WHEN v_defer_page_payload THEN coalesce(v_branch_data_expr, v_data_expr) ELSE NULL END,
            CASE WHEN v_defer_page_payload THEN coalesce(v_branch_source_expr, v_source_expr) ELSE NULL END,
            CASE WHEN v_report IS NOT NULL THEN v_sums_expr END, v_report_ctes),
            NULL, current_schema(), v_request_bindings) AS executed;
        IF (v_rows ->> 'invalid')::boolean THEN
            RAISE EXCEPTION 'Dynamic View result contains an invalid or RLS-unavailable row key';
        END IF;
        IF (v_rows ->> 'duplicated')::boolean THEN RAISE EXCEPTION 'Dynamic View result contains a duplicated row key'; END IF;
        v_window_result := v_rows -> 'window';
        v_report_result := v_rows -> 'report';
        v_retained_rows := coalesce(v_rows -> 'retained', '[]'::jsonb);
        IF v_branch_mode = 2 AND jsonb_array_length(v_group_prefix) > 0 AND
            (v_window_result ->> '1')::integer + v_row_count +
            (v_window_result ->> '2')::integer = 0 THEN
            RAISE EXCEPTION 'Ordinary group prefix is unavailable in the qualifying result';
        END IF;
        v_rows := v_rows -> 'rows';
    ELSIF v_report IS NOT NULL AND NOT v_export THEN
        -- Reuse the same FROM, joins, RLS role, bindings and predicates, without
        -- sorting, building JSON rows or materializing reference presentations.
        SELECT executed.row_count, executed.rows INTO v_row_count, v_report_result
        FROM a_execute_rls_list_query(format(
            'SELECT count(*)::integer, %s FROM %s %s WHERE %s',
            v_sums_expr, v_source_from_sql, v_plan ->> 'joins', v_filter_sql
        ), NULL, current_schema(), v_request_bindings) AS executed;
        v_rows := '[]'::jsonb;
    ELSE
    SELECT executed.row_count, executed.rows
      INTO v_row_count, v_rows
      FROM a_execute_rls_list_query(format($sql$
        WITH limited_rows AS MATERIALIZED (
            SELECT %1$s AS ref_value,
                   %2$s AS key_value,
                   %3$s AS key_valid,
                   %4$s AS data_value,
                   %5$s AS source_value,
                   row_number() OVER (ORDER BY %11$s) AS sort_position
              FROM %6$s %9$s
             WHERE (%10$s) AND ($1::uuid IS NULL OR %1$s = to_jsonb($1::text))
             ORDER BY %11$s
             LIMIT %7$s
        )
        SELECT count(*)::integer,
               CASE WHEN count(*) <= %8$s THEN jsonb_build_array(%12$s, COALESCE(
                   jsonb_agg(
                       jsonb_build_object(
                           'key', key_value,
                           'key_valid', key_valid,
                           'data', data_value,
                           'source', source_value
                       )
                       ORDER BY sort_position
                   ),
                   '[]'::jsonb
               )) ELSE NULL END
          FROM limited_rows
        $sql$,
        v_row_key_expr,
        v_row_key_expr,
        v_row_key_valid_expr,
        v_data_expr,
        v_source_expr,
        v_source_from_sql,
        v_row_limit + 1,
        v_row_limit,
        v_plan ->> 'joins',
        v_filter_sql,
        v_order_sql,
        v_sums_expr
    ), in_target_ref, current_schema(), v_request_bindings) AS executed;
    v_report_result := v_rows -> 0;
    v_rows := v_rows -> 1;
    END IF;
    IF v_export AND v_row_count > v_row_limit THEN
        call a_log_error(result.msg, result.failed, 'Report exceeds 50,000 rows. Narrow the selection before exporting.');
        RETURN;
    END IF;
    IF v_report IS NULL AND v_row_count > v_row_limit THEN
        call a_log_error(result.msg, result.failed, 'View result exceeds the MVP row limit');
        RETURN;
    END IF;
    IF EXISTS (
        SELECT 1
          FROM jsonb_array_elements(COALESCE(v_rows, '[]'::jsonb)) AS rows(row_value)
         WHERE rows.row_value -> 'key_valid' IS DISTINCT FROM 'true'::jsonb
    ) THEN
        call a_log_error(result.msg, result.failed,
            'Dynamic View result contains an invalid or RLS-unavailable row key');
        RETURN;
    END IF;
    IF EXISTS (
        SELECT 1
          FROM jsonb_array_elements(COALESCE(v_rows, '[]'::jsonb)) AS rows(row_value)
         GROUP BY rows.row_value -> 'key'
        HAVING count(*) > 1
    ) THEN
        call a_log_error(result.msg, result.failed,
            'Dynamic View result contains a duplicated row key');
        RETURN;
    END IF;

    SELECT jsonb_build_object(
               v_response_data_id,
               COALESCE(jsonb_agg(rows.row_value -> 'data' ORDER BY rows.ordinality), '[]'::jsonb),
               v_response_refs_id,
               COALESCE((
                   SELECT jsonb_agg(a_www_ref_data(distinct_refs.ref_value) ORDER BY distinct_refs.ref_value)
                   FROM (
                       SELECT DISTINCT refs.ref_value
                       FROM jsonb_array_elements(COALESCE(v_rows, '[]'::jsonb)) AS source_rows(row_value)
                       CROSS JOIN LATERAL jsonb_array_elements(source_rows.row_value -> 'source') AS typed_values(value)
                       CROSS JOIN LATERAL a_www_typed_reference_values(
                           typed_values.value ->> 0,
                           typed_values.value -> 2,
                           (typed_values.value ->> 1)::boolean
                       ) AS refs(ref_value)
                   ) distinct_refs
               ), '[]'::jsonb)
           )
      INTO out_json
      FROM jsonb_array_elements(COALESCE(v_rows, '[]'::jsonb)) WITH ORDINALITY AS rows(row_value, ordinality);
    IF v_report IS NOT NULL THEN
        out_json := out_json || jsonb_build_object('14', CASE WHEN v_window_result IS NOT NULL
            THEN v_report_result ELSE jsonb_build_array(v_row_count, v_report_result) END);
    END IF;
    IF v_window_result IS NOT NULL THEN out_json := out_json || jsonb_build_object('3', v_window_result); END IF;
    IF v_branch IS NOT NULL THEN
        out_json := out_json || jsonb_build_object('4', jsonb_build_object(
            '1', v_branch_mode, '2', v_branch -> '3', '3', out_json -> v_response_data_id,
            '5', coalesce((SELECT jsonb_agg(jsonb_build_array(value -> 'position', v_branch_mode, value -> 'key'))
                FROM jsonb_array_elements(v_retained_rows)), '[]'::jsonb)))
            || jsonb_build_object(v_response_data_id, '[]'::jsonb);
    END IF;
    -- Journal reads must not produce new rows in the journal being read.
    IF v_main_type_id IS DISTINCT FROM '1f830' THEN
        PERFORM a_event_log_emit(ctx, '_$Access$_.Access',
            CASE WHEN v_main_type_id IS NULL THEN v_view_ref
                ELSE ('00000000-0000-0000-0000-00000000' || right(v_main_type_id, 4))::uuid END,
            'View request completed');
    END IF;
EXCEPTION WHEN OTHERS THEN
    CALL a_log_exception(result.msg, result.failed, false, SQLSTATE, SQLERRM, SQLERRM);
END;
$$ LANGUAGE plpgsql;

DROP PROCEDURE IF EXISTS a_call_www_get_obj CASCADE;
CREATE PROCEDURE a_call_www_get_obj(IN ctx a_ctx, INOUT result a_result, IN in_json jsonb, INOUT out_json jsonb) AS
$$
DECLARE
    v_ref uuid;
    v_type_id text;
    v_positional jsonb;
    v_data jsonb;
    v_refs jsonb;
    v_request_ref_id CONSTANT text := a_www_protocol_field_id('object.request.ref');
    v_response_data_id CONSTANT text := a_www_protocol_field_id('object.response.data');
    v_response_refs_id CONSTANT text := a_www_protocol_field_id('object.response.refs');
BEGIN
    IF result.failed THEN RETURN; END IF;

    IF jsonb_typeof(in_json) IS DISTINCT FROM 'object'
       OR (SELECT count(*) FROM jsonb_object_keys(in_json)) <> 1
       OR NOT in_json ? v_request_ref_id
       OR jsonb_typeof(in_json -> v_request_ref_id) <> 'string'
    THEN
        call a_log_error(result.msg, result.failed, 'Get object request must contain only UUID field id 1');
        RETURN;
    END IF;

    BEGIN
        v_ref := (in_json ->> v_request_ref_id)::uuid;
    EXCEPTION WHEN invalid_text_representation THEN
        call a_log_error(result.msg, result.failed, 'Get object field id 1 must be a UUID');
        RETURN;
    END;

    v_type_id := a_www_persistent_type_id(v_ref);
    call a_www_require_type_site(ctx, result, v_type_id);
    IF result.failed THEN RETURN; END IF;
    call a_call_conf_get_obj(ctx, result, v_ref, v_positional);
    IF result.failed THEN RETURN; END IF;
    v_data := a_www_positional_to_id_json(v_type_id, v_positional, true);
    SELECT COALESCE(jsonb_agg(a_www_ref_data(refs.ref_value) ORDER BY refs.ref_value), '[]'::jsonb)
      INTO v_refs
      FROM (
          SELECT DISTINCT ref_value
            FROM a_www_object_reference_values(v_type_id, v_data, true) AS ref_values(ref_value)
           WHERE ref_value <> v_ref
      ) refs;
    out_json := jsonb_build_object(v_response_data_id, v_data, v_response_refs_id, v_refs) ||
        jsonb_strip_nulls(jsonb_build_object(a_www_protocol_field_id('object.response.capabilities'),
            a_object_capabilities(ctx,v_type_id,v_ref)));
END;
$$ LANGUAGE plpgsql;

DROP PROCEDURE IF EXISTS a_call_www_save_obj CASCADE;
CREATE PROCEDURE a_call_www_save_obj(IN ctx a_ctx, INOUT result a_result, IN in_json jsonb, INOUT out_json jsonb) AS
$$
DECLARE
    v_type_ref uuid;
    v_type_id text;
    v_ref_suffix text;
    v_data jsonb;
    v_views jsonb;
    v_ref_token jsonb;
    v_saved_data jsonb;
    v_saved_ref uuid;
    v_creation_key uuid;
    v_is_creation boolean;
    v_view_request jsonb;
    v_view_response jsonb;
    v_view_results jsonb := '[]'::jsonb;
    v_request_type_id CONSTANT text := a_www_protocol_field_id('object.request.type');
    v_request_data_id CONSTANT text := a_www_protocol_field_id('object.request.data');
    v_request_views_id CONSTANT text := a_www_protocol_field_id('object.request.views');
    v_creation_key_id CONSTANT text := a_www_protocol_field_id('object.request.creation_key');
    v_characteristics_id CONSTANT text := a_www_protocol_field_id('object.request.characteristics');
    v_params_id CONSTANT text := a_www_protocol_field_id('object.request.params');
    v_mode_id CONSTANT text := a_www_protocol_field_id('object.request.document_write_mode');
    v_response_data_id CONSTANT text := a_www_protocol_field_id('object.response.data');
    v_response_views_id CONSTANT text := a_www_protocol_field_id('object.response.views');
    v_standard_ref_id CONSTANT text := a_www_protocol_field_id('standard.ref');
BEGIN
    IF result.failed THEN RETURN; END IF;

    IF jsonb_typeof(in_json) IS DISTINCT FROM 'object'
       OR in_json - ARRAY[v_request_type_id, v_request_data_id, v_request_views_id, v_creation_key_id, v_characteristics_id, v_params_id, v_mode_id] <> '{}'::jsonb
       OR (in_json ? v_mode_id AND jsonb_typeof(in_json -> v_mode_id) <> 'string')
       OR NOT in_json ? v_request_type_id
       OR NOT in_json ? v_request_data_id
       OR NOT in_json ? v_request_views_id
       OR NOT in_json ? v_creation_key_id
       OR jsonb_typeof(in_json -> v_request_type_id) <> 'string'
       OR jsonb_typeof(in_json -> v_request_data_id) <> 'object'
       OR jsonb_typeof(in_json -> v_request_views_id) <> 'array'
       OR (in_json ? v_characteristics_id AND jsonb_typeof(in_json -> v_characteristics_id) <> 'array')
    THEN
        call a_log_error(result.msg, result.failed, 'Save object request must contain type, data, views, and creation key field ids');
        RETURN;
    END IF;

    BEGIN
        v_type_ref := (in_json ->> v_request_type_id)::uuid;
    EXCEPTION WHEN invalid_text_representation THEN
        call a_log_error(result.msg, result.failed, 'Save object type field id 1 must be a UUID');
        RETURN;
    END;

    v_ref_suffix := a_www_uuid_type_suffix(v_type_ref);
    v_type_id := a_www_persistent_type_id(v_type_ref);
    v_data := in_json -> v_request_data_id;
    v_views := in_json -> v_request_views_id;

    IF NOT EXISTS (
        SELECT 1 FROM a_type_map tm
         WHERE tm.id = v_type_id AND tm.pg_object_kind = 'table' AND tm.typ IS DISTINCT FROM 'md_enum'
    ) THEN
        call a_log_error(result.msg, result.failed, 'Save object type is unavailable for writing');
        RETURN;
    END IF;
    call a_www_require_type_site(ctx, result, v_type_id);
    IF result.failed THEN RETURN; END IF;

    IF v_data ? v_standard_ref_id AND jsonb_typeof(v_data -> v_standard_ref_id) <> 'null' THEN
        IF jsonb_typeof(v_data -> v_standard_ref_id) <> 'string' THEN
            call a_log_error(result.msg, result.failed, 'Save object ref field must be a UUID string');
            RETURN;
        END IF;
        BEGIN
            v_ref_token := to_jsonb((v_data ->> v_standard_ref_id)::uuid);
        EXCEPTION WHEN invalid_text_representation THEN
            call a_log_error(result.msg, result.failed, 'Save object ref field must be a UUID string');
            RETURN;
        END;
        IF a_www_uuid_type_suffix((v_ref_token #>> '{}')::uuid) <> v_ref_suffix THEN
            call a_log_error(result.msg, result.failed, 'Save object ref type does not match request type');
            RETURN;
        END IF;
        -- The typed empty reference is creation in the common object-save pipeline.
        -- Normalize it before admission so no alternate wire representation skips receipts.
        IF replace(v_ref_token #>> '{}', '-', '') = repeat('0', 28) || v_ref_suffix THEN
            v_data := jsonb_set(v_data, ARRAY[v_standard_ref_id], 'null'::jsonb);
        END IF;
    END IF;

    v_is_creation := NOT v_data ? v_standard_ref_id OR jsonb_typeof(v_data -> v_standard_ref_id) = 'null';
    IF v_is_creation THEN
        IF jsonb_typeof(in_json -> v_creation_key_id) IS DISTINCT FROM 'string' THEN
            RAISE EXCEPTION 'New object requires a creation key';
        END IF;
        v_creation_key := (in_json ->> v_creation_key_id)::uuid;
        IF v_creation_key = '00000000-0000-0000-0000-000000000000'::uuid THEN
            RAISE EXCEPTION 'Creation key must be non-empty';
        END IF;
        -- Serialize even concurrent first requests. A receipt is committed atomically
        -- with the object and all lifecycle handlers; rollback leaves the key reusable.
        PERFORM pg_advisory_xact_lock(hashtextextended(current_schema() || ':create:' || v_creation_key::text, 0));
        IF EXISTS (SELECT 1 FROM a_object_creation_receipt WHERE creation_key = v_creation_key) THEN
            CALL a_log_error(result.msg, result.failed, 'This creation request has already committed; check the saved object before continuing');
            RETURN;
        END IF;
    ELSIF jsonb_typeof(in_json -> v_creation_key_id) IS DISTINCT FROM 'null' THEN
        RAISE EXCEPTION 'Existing object update must not contain a creation key';
    END IF;

    call a_call_json_save_obj(ctx, result, v_type_id, v_data, v_saved_data, in_json -> v_characteristics_id,
        in_params => in_json -> v_params_id, in_load_mode => false,
        in_document_write_mode => in_json ->> v_mode_id);
    IF result.failed THEN RETURN; END IF;
    BEGIN
        v_saved_ref := (v_saved_data ->> v_standard_ref_id)::uuid;
    EXCEPTION WHEN invalid_text_representation THEN
        call a_log_error(result.msg, result.failed, 'Saved object response has no valid reference');
        RETURN;
    END;
    IF v_saved_ref IS NULL THEN
        call a_log_error(result.msg, result.failed, 'Saved object response has no valid reference');
        RETURN;
    END IF;
    IF v_is_creation THEN
        INSERT INTO a_object_creation_receipt(creation_key, real_user_ref, effective_user_ref, type_id, object_ref)
        VALUES (v_creation_key, ctx.real_user_ref, ctx.current_user_ref, v_type_id, v_saved_ref);
    END IF;

    FOR v_view_request IN SELECT value FROM jsonb_array_elements(v_views)
    LOOP
        v_view_response := '{}'::jsonb;
        call a_call_www_view(ctx, result, v_view_request, v_view_response, v_saved_ref);
        IF result.failed THEN RETURN; END IF;
        v_view_results := v_view_results || jsonb_build_array(v_view_response);
    END LOOP;

    out_json := jsonb_build_object(
        v_response_data_id, v_saved_data,
        v_response_views_id, v_view_results
    ) || jsonb_strip_nulls(jsonb_build_object(a_www_protocol_field_id('object.response.capabilities'),
        a_object_capabilities(ctx,v_type_id,v_saved_ref)));
    IF in_json ? v_characteristics_id THEN
        out_json := out_json || jsonb_build_object(a_www_protocol_field_id('object.response.characteristics'),
            a_characteristic_saved_changes(a_characteristic_binding('object', v_type_id), v_saved_ref, in_json -> v_characteristics_id));
    END IF;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE PROCEDURE a_call_www_delete_obj(
    IN ctx a_ctx, INOUT result a_result, IN in_json jsonb, INOUT out_json jsonb
) AS $delete_api$
DECLARE
    object_ref uuid;
    expected_version bigint;
    type_id text;
    object_type record;
    removed boolean;
    call_result record;
BEGIN
    IF result.failed THEN RETURN; END IF;
    IF jsonb_typeof(in_json) IS DISTINCT FROM 'object'
       OR (SELECT count(*) FROM jsonb_object_keys(in_json)) <> 2
       OR jsonb_typeof(in_json -> '1') IS DISTINCT FROM 'string'
       OR jsonb_typeof(in_json -> '2') IS DISTINCT FROM 'number'
       OR (in_json ->> '2') !~ '^(0|[1-9][0-9]*)$' THEN
        RAISE EXCEPTION 'Delete object request requires reference id 1 and non-negative expected version id 2';
    END IF;
    object_ref := (in_json ->> '1')::uuid;
    expected_version := (in_json ->> '2')::bigint;
    type_id := a_www_persistent_type_id(object_ref);
    CALL a_www_require_type_site(ctx, result, type_id);
    IF result.failed THEN RETURN; END IF;
    SELECT * INTO object_type FROM a_type_map WHERE id = type_id AND t_typ = 't';
    IF NOT FOUND THEN RAISE EXCEPTION 'Deleted object type metadata is unavailable'; END IF;
    EXECUTE format('CALL %1$I.a_call_delete_obj($1,$2,jsonb_populate_record(NULL::%1$I.%2$I,$3),$4)',
        current_schema(), object_type.type_name)
        INTO call_result USING ctx, result,
            jsonb_build_object('ref$', object_ref, 'version$', expected_version), false;
    result := call_result.result;
    removed := call_result.removed;
    IF result.failed THEN RETURN; END IF;
    out_json := jsonb_build_object('1', object_ref, '2', removed);
END;
$delete_api$ LANGUAGE plpgsql;

DROP PROCEDURE IF EXISTS a_call_www_custom_trigger CASCADE;
CREATE PROCEDURE a_call_www_custom_trigger(IN ctx a_ctx, INOUT result a_result, IN in_json jsonb, INOUT out_json jsonb) AS
$$
DECLARE
    dispatch_data jsonb;
    dispatch_type_id text;
    reference_data jsonb;
BEGIN
    IF result.failed THEN RETURN; END IF;
    IF ctx.dispatch_target IS NULL THEN
        call a_log_error(result.msg, result.failed, 'Custom trigger dispatch target is unavailable');
        RETURN;
    END IF;

    /*
       Keep the complete transaction-controlling path as nested CALL commands.
       The runtime connection owns the trusted configuration-schema search_path,
       so this unqualified name resolves to the dispatcher published by Save to PG.
    */
    CALL a_custom_trigger_dispatch(
        ctx.dispatch_target,
        ctx,
        result,
        in_json -> 'value',
        dispatch_data
    );
    IF result.failed THEN RETURN; END IF;
    IF EXISTS(SELECT FROM a_exchange_operation WHERE procedure_name=ctx.dispatch_target) THEN
        CALL a_exchange_verify_dispatch(ctx,dispatch_data);
    END IF;
    IF a_hook_pending(ctx) IS NOT NULL THEN RETURN; END IF;
    dispatch_type_id := a_get_custom_trigger_output_type_id(ctx.dispatch_target);
    IF dispatch_type_id IS NULL THEN
        CALL a_log_error(result.msg, result.failed, 'Custom trigger output metadata is unavailable'); RETURN;
    END IF;
    SELECT coalesce(jsonb_agg(a_www_ref_data(refs.ref_value) ORDER BY refs.ref_value), '[]'::jsonb)
      INTO reference_data
      FROM (SELECT DISTINCT ref_value
              FROM a_www_object_reference_values(dispatch_type_id, dispatch_data, false) AS reference_values(ref_value)) refs;
    out_json := jsonb_build_object('data', dispatch_data, 'refs', reference_data);
END;
$$ LANGUAGE plpgsql;

DROP PROCEDURE IF EXISTS a_call_www CASCADE;
DROP PROCEDURE IF EXISTS a_call_www_info_register CASCADE;
-- A filtered record set uses the same RLS and lifecycle checks as a single record.
-- A failed member rolls back all preceding members of this request.
CREATE OR REPLACE PROCEDURE a_call_info_register_set(IN ctx a_ctx, INOUT result a_result,
    IN register_id text, IN request jsonb, INOUT response jsonb)
LANGUAGE plpgsql AS $record_set$
DECLARE
    scope jsonb := request->'filter';
    current_rows jsonb;
    previous_by_key jsonb;
    incoming_by_key jsonb;
    canonical_scope jsonb;
    member record;
    key_data jsonb;
    event_data jsonb;
    periodicity text;
    replacing boolean;
BEGIN
    response := NULL;
    IF request->>'operation'='read_set' THEN
        IF (request - ARRAY['type_id','operation','filter']) <> '{}' OR jsonb_typeof(scope) IS DISTINCT FROM 'object' THEN
            RAISE EXCEPTION 'Invalid record set read envelope';
        END IF;
    ELSE
        IF jsonb_typeof(scope) IS DISTINCT FROM 'object' OR jsonb_typeof(request->'rows') IS DISTINCT FROM 'array'
            OR jsonb_typeof(request->'replace') IS DISTINCT FROM 'boolean'
            OR NOT request ? 'expected' OR jsonb_typeof(request->'expected') NOT IN ('string','null')
            OR (request - ARRAY['type_id','operation','filter','rows','replace','expected']) <> '{}' THEN
            RAISE EXCEPTION 'Invalid record set write envelope';
        END IF;
        replacing := (request->>'replace')::boolean;
    END IF;
    SELECT register_periodicity INTO STRICT periodicity FROM a_type_map WHERE id=register_id AND typ='md_independent_info_register';
    IF scope ? '-13' THEN scope := a_info_register_period_row(scope,periodicity); END IF;
    -- A set filter may omit any key field. The register read validates the supplied dimensions.
    IF replacing IS NOT NULL AND a_runtime_write_refusal(ctx) IS NOT NULL THEN RAISE EXCEPTION 'Register writes are unavailable'; END IF;
    CALL a_call_json_info_register(ctx,result,register_id,'read','[]',scope,current_rows);
    IF result.failed THEN RETURN; END IF;
    IF replacing IS NOT NULL THEN
        IF request->>'expected' IS NOT NULL AND request->>'expected' <> md5(current_rows::text) THEN
            CALL a_log_error(result.msg, result.failed, 'Register record set changed. Reload before writing.');
            RETURN;
        END IF;
        SELECT coalesce(jsonb_object_agg(a_info_register_editor_key(register_id,r)::text,r),'{}') INTO previous_by_key
        FROM jsonb_array_elements(current_rows) r;
        SELECT coalesce(jsonb_object_agg_unique(a_info_register_editor_key(register_id,r)::text,r),'{}') INTO incoming_by_key
        FROM (SELECT a_info_register_period_row(value,periodicity) r FROM jsonb_array_elements(request->'rows')) incoming;
        FOR member IN SELECT * FROM jsonb_each(incoming_by_key) ORDER BY key LOOP
            key_data := member.key::jsonb;
            IF canonical_scope IS NULL THEN
                -- The row has a complete key. Normalize the filter once with the same
                -- storage codecs, retaining only dimensions supplied by the caller.
                SELECT coalesce(jsonb_object_agg(k.key,k.value),'{}') INTO canonical_scope
                FROM jsonb_each(a_info_register_editor_key(register_id,member.value || scope)) k
                WHERE scope ? k.key;
            END IF;
            IF NOT key_data @> canonical_scope THEN
                CALL a_log_error(result.msg, result.failed, 'Register row is outside the record set filter');
                RAISE SQLSTATE 'P3401';
            END IF;
            IF replacing AND previous_by_key ? member.key THEN
                CALL a_call_json_info_register_editor(ctx,result,register_id,'update',key_data,
                    to_jsonb((previous_by_key->member.key)::text),member.value,event_data);
            ELSE
                CALL a_call_json_info_register_editor(ctx,result,register_id,'create',key_data,'null',member.value,event_data);
            END IF;
            IF result.failed THEN RAISE SQLSTATE 'P3401'; END IF;
        END LOOP;
        IF replacing THEN
            FOR member IN SELECT * FROM jsonb_each(previous_by_key) p WHERE NOT incoming_by_key ? p.key ORDER BY key LOOP
                CALL a_call_json_info_register_editor(ctx,result,register_id,'delete',member.key::jsonb,
                    to_jsonb(member.value::text),'null',event_data);
                IF result.failed THEN RAISE SQLSTATE 'P3401'; END IF;
            END LOOP;
        END IF;
        CALL a_call_json_info_register(ctx,result,register_id,'read','[]',scope,current_rows);
        IF result.failed THEN RAISE SQLSTATE 'P3401'; END IF;
    END IF;
    response := jsonb_build_object('rows',current_rows,'expected',md5(current_rows::text));
EXCEPTION WHEN SQLSTATE 'P3401' THEN RETURN;
WHEN serialization_failure OR deadlock_detected THEN RAISE;
END $record_set$;
REVOKE ALL ON PROCEDURE a_call_info_register_set(a_ctx,a_result,text,jsonb,jsonb) FROM PUBLIC,r1_runtime;

CREATE PROCEDURE a_call_www_info_register(IN ctx a_ctx, INOUT result a_result, IN in_json jsonb, INOUT out_json jsonb) AS
$$
DECLARE
    type_id text;
    data jsonb;
    register_table name;
    sliced record;
    at_period timestamp;
BEGIN
    IF result.failed THEN RETURN; END IF;
    IF jsonb_typeof(in_json) IS DISTINCT FROM 'object' OR
        NOT in_json ?& ARRAY['type_id', 'operation'] OR
        jsonb_typeof(in_json -> 'type_id') IS DISTINCT FROM 'string' OR
        jsonb_typeof(in_json -> 'operation') IS DISTINCT FROM 'string' THEN
        CALL a_log_error(result.msg, result.failed, 'Invalid independent information register request');
        RETURN;
    END IF;
    type_id := in_json ->> 'type_id';
    IF type_id !~ '^1[0-9a-f]{4}$' THEN
        CALL a_log_error(result.msg, result.failed, 'Invalid independent information register type id');
        RETURN;
    END IF;
    CALL a_www_require_type_site(ctx, result, type_id);
    IF result.failed THEN RETURN; END IF;
    IF in_json ->> 'operation' = 'read' THEN
        IF NOT in_json ?& ARRAY['rows', 'filter'] OR
           (SELECT count(*) FROM jsonb_object_keys(in_json)) <> 4 THEN
            CALL a_log_error(result.msg, result.failed, 'Invalid register read envelope');
            RETURN;
        END IF;
        CALL a_call_json_info_register(ctx, result, type_id, 'read', in_json -> 'rows', in_json -> 'filter', data);
    ELSIF in_json ->> 'operation' IN ('read_set','write_set') THEN
        CALL a_call_info_register_set(ctx,result,type_id,in_json,data);
    ELSIF in_json ->> 'operation' IN ('slice_first','slice_last') THEN
        IF NOT in_json ?& ARRAY['at','inclusive','filter'] OR (SELECT count(*) FROM jsonb_object_keys(in_json)) <> 5
           OR jsonb_typeof(in_json -> 'inclusive') <> 'boolean' OR jsonb_typeof(in_json -> 'filter') <> 'object' THEN
            CALL a_log_error(result.msg, result.failed, 'Invalid independent register slice envelope');
            RETURN;
        END IF;
        SELECT t.type_name INTO register_table FROM a_type_map t WHERE t.id = type_id
            AND t.typ = 'md_independent_info_register' AND t.register_periodicity IS NOT NULL;
        IF NOT FOUND THEN
            CALL a_log_error(result.msg, result.failed, 'Independent register slices require calendar periodicity');
            RETURN;
        END IF;
        IF jsonb_typeof(in_json -> 'at') <> 'null' THEN
            SELECT out_period INTO at_period FROM a_register_decode_query_boundary(type_id, 'slice', 'time', in_json -> 'at');
        END IF;
        EXECUTE format('CALL a_read_independent_slice_json($1,$2,$3,$4,$5,$6,$7,ARRAY[]::%I.%I[],NULL::jsonb)',
            current_schema(), register_table) INTO sliced USING ctx, result, type_id, substr(in_json ->> 'operation', 7),
                at_period, (in_json ->> 'inclusive')::boolean, in_json -> 'filter';
        result := sliced.result;
        data := sliced.rows_json;
    ELSIF in_json ->> 'operation' IN ('load', 'create', 'update', 'delete') THEN
        IF NOT in_json ?& ARRAY['key', 'expected', 'candidate'] OR
           (SELECT count(*) FROM jsonb_object_keys(in_json)) <> 5 THEN
            CALL a_log_error(result.msg, result.failed, 'Invalid register editor envelope');
            RETURN;
        END IF;
        CALL a_call_json_info_register_editor(ctx, result, type_id, in_json ->> 'operation',
            in_json -> 'key', in_json -> 'expected', in_json -> 'candidate', data);
    ELSE
        CALL a_log_error(result.msg, result.failed, 'Unknown independent information register operation');
        RETURN;
    END IF;
    IF result.failed THEN RETURN; END IF;
    out_json := jsonb_build_object('data', data);
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE PROCEDURE a_call_www_edit_lock(IN ctx a_ctx, INOUT result a_result, IN request jsonb, INOUT response jsonb)
LANGUAGE plpgsql AS $api$
DECLARE form uuid; op text := request->>'operation';
BEGIN
    IF result.failed THEN RETURN; END IF;
    IF jsonb_typeof(request) IS DISTINCT FROM 'object' OR jsonb_typeof(request->'form_id') IS DISTINCT FROM 'string'
       OR op IS NULL OR op NOT IN ('lock','unlock','renew') OR request - (CASE op
           WHEN 'lock' THEN ARRAY['operation','form_id','type_id','key','version']
           WHEN 'unlock' THEN ARRAY['operation','form_id','type_id','key'] ELSE ARRAY['operation','form_id'] END) <> '{}'
       OR op='lock' AND NOT request ?& ARRAY['type_id','key']
       OR request ? 'type_id' AND (jsonb_typeof(request->'type_id') IS DISTINCT FROM 'string' OR request->>'type_id' !~ '^1[0-9a-f]{4}$')
       OR request ? 'version' AND (jsonb_typeof(request->'version') NOT IN ('null','number') OR request->>'version' !~ '^[0-9]+$') THEN
        RAISE EXCEPTION 'Invalid edit lock request';
    END IF;
    form := (request->>'form_id')::uuid;
    IF op='lock' THEN CALL a_call_lock_data_for_edit(ctx,result,request->>'type_id',request->'key',(request->>'version')::bigint,form,900,response);
    ELSIF op='unlock' THEN CALL a_call_unlock_data_for_edit(ctx,result,request->>'type_id',request->'key',form);
    ELSE CALL a_call_renew_edit_locks(ctx,result,form); END IF;
EXCEPTION WHEN serialization_failure OR deadlock_detected THEN RAISE;
WHEN OTHERS THEN CALL a_log_error(result.msg,result.failed,SQLERRM);
END $api$;
REVOKE ALL ON PROCEDURE a_call_www_edit_lock(a_ctx,a_result,jsonb,jsonb) FROM PUBLIC,r1_runtime;

-- Recalculation rebuilds the entire physical register, including keys outside
-- the caller's movement filters. It never returns stored rows or key counts.
CREATE OR REPLACE PROCEDURE a_call_www_register_totals(
    IN ctx a_ctx, INOUT result a_result, IN request jsonb, INOUT response jsonb
) LANGUAGE plpgsql AS $totals$
DECLARE
    operation text := request->>'action';
    grants jsonb;
    available jsonb;
    selected text[];
    register_id text;
BEGIN
    IF result.failed THEN RETURN; END IF;
    IF ctx.site IS NULL OR a_reference_admin(ctx) IS NOT TRUE OR a_runtime_write_refusal(ctx) IS NOT NULL THEN
        CALL a_log_error(result.msg,result.failed,'Recalculating totals requires write access as an administrator');
        RETURN;
    END IF;
    grants := a_capabilities(ctx);
    IF ((grants->>'system')::int & 8) IS DISTINCT FROM 8 THEN
        CALL a_log_error(result.msg,result.failed,'Recalculating totals is unavailable');
        RETURN;
    END IF;

    SELECT coalesce(jsonb_agg(jsonb_build_object(
        'id',u.id, 'present',u.present,
        'first',u.first,
        'last',u.last,
        'through',u.through
    ) ORDER BY u.id COLLATE "C"),'[]'::jsonb) INTO available
    FROM (
        SELECT m.id, o.use_present AS present,
               to_char(o.first_period,'YYYY-MM') AS first,
               to_char(o.last_period,'YYYY-MM') AS last,
               to_char(o.last_period - interval '1 month','YYYY-MM') AS through
        FROM a_register_balance_options o JOIN a_type_map m ON m.id=o.type_id
        WHERE m.t_typ='t' AND m.typ='md_accumulation_register' AND m.pg_object_kind='table'
          AND ctx.site=ANY(m.sites) AND o.use_totals AND (o.use_present OR o.last_period IS NOT NULL)
          AND ((grants->'types'->>(('x'||right(m.id,4))::bit(16)::int)::text)::int & 1)=1
        UNION ALL
        SELECT m.id, o.actual_period AS present,
               to_char(NULLIF(o.min_calculated_period, '0001-01-01'::timestamp),'YYYY-MM') AS first,
               to_char(CASE WHEN o.last_period > '0001-01-01'::timestamp THEN o.last_period + interval '1 month' END,'YYYY-MM') AS last,
               to_char(NULLIF(o.last_period, '0001-01-01'::timestamp),'YYYY-MM') AS through
        FROM a_accounting_register_options o JOIN a_type_map m ON m.id=o.type_id
        WHERE m.t_typ='t' AND m.typ='md_accounting_register' AND m.pg_object_kind='table'
          AND ctx.site=ANY(m.sites) AND o.use_totals AND (o.actual_period OR o.last_period > '0001-01-01'::timestamp)
          AND ((grants->'types'->>(('x'||right(m.id,4))::bit(16)::int)::text)::int & 1)=1
    ) u;

    IF request='{"action":"list"}'::jsonb THEN
        response := jsonb_build_object('data',available);
        RETURN;
    END IF;
    IF operation IS DISTINCT FROM 'recalculate' OR jsonb_typeof(request->'registers') IS DISTINCT FROM 'array'
       OR request - ARRAY['action','registers'] <> '{}'::jsonb THEN
        CALL a_log_error(result.msg,result.failed,'Invalid register totals request');
        RETURN;
    END IF;

    -- Resolve the complete selection before taking any write locks. Matching
    -- JSON strings also rejects duplicate, missing and non-string identifiers.
    SELECT array_agg(item.id ORDER BY item.id COLLATE "C") INTO selected
      FROM jsonb_to_recordset(available) AS item(id text)
     WHERE (request->'registers') ? item.id;
    IF selected IS NULL OR cardinality(selected) <> jsonb_array_length(request->'registers') THEN
        CALL a_log_error(result.msg,result.failed,'Select available accumulation registers with totals enabled');
        RETURN;
    END IF;
    FOREACH register_id IN ARRAY selected LOOP
        IF EXISTS (SELECT FROM a_type_map WHERE id = register_id AND typ = 'md_accounting_register') THEN
            CALL a_accounting_recalc_totals(register_id);
        ELSE
            CALL a_recalculate_balance_periods(register_id);
        END IF;
    END LOOP;
    response := jsonb_build_object('data',to_jsonb(selected));
END $totals$;
REVOKE ALL ON PROCEDURE a_call_www_register_totals(a_ctx,a_result,jsonb,jsonb) FROM PUBLIC,r1_runtime;

CREATE PROCEDURE a_call_www(IN ctx a_ctx, INOUT result a_result, IN in_json jsonb, INOUT out_json jsonb) AS
$$
BEGIN
    IF result.failed THEN RETURN; END IF;

    IF ctx.proc = 'view' THEN
        call a_call_www_view(ctx, result, in_json, out_json);
    ELSIF ctx.proc = 'choice' THEN
        call a_call_www_choice(ctx, result, in_json, out_json);
    ELSIF ctx.proc = 'get_obj' THEN
        call a_call_www_get_obj(ctx, result, in_json, out_json);
    ELSIF ctx.proc = 'save_obj' THEN
        call a_call_www_save_obj(ctx, result, in_json, out_json);
    ELSIF ctx.proc = 'delete_obj' THEN
        call a_call_www_delete_obj(ctx, result, in_json, out_json);
    ELSIF ctx.proc = 'edit_lock' THEN
        CALL a_call_www_edit_lock(ctx,result,in_json,out_json);
    ELSIF ctx.proc = 'info_register' THEN
        call a_call_www_info_register(ctx, result, in_json, out_json);
    ELSIF ctx.proc = 'print_template' THEN
        CALL a_call_print_template(ctx, result, in_json, out_json);
    ELSIF ctx.proc = 'register_totals' THEN
        CALL a_call_www_register_totals(ctx, result, in_json, out_json);
    ELSIF ctx.proc = 'reference_tools' THEN
        CALL a_call_www_reference_tools(ctx, result, in_json, out_json);
    ELSIF ctx.proc = 'characteristics' THEN
        call a_call_www_characteristics(ctx, result, in_json, out_json);
    ELSIF ctx.proc = 'custom_trigger' THEN
        call a_call_www_custom_trigger(ctx, result, in_json, out_json);
    ELSIF ctx.proc = 'skd_report' THEN
        call a_call_skd_report(ctx, result, in_json, out_json);
    ELSE
        call a_log_error(result.msg, result.failed, 'Unknown call - ' || ctx.proc);
    END IF;
END;
$$ LANGUAGE plpgsql;
