-- Build display text for references using their published presentation metadata.
CREATE OR REPLACE FUNCTION a_presentation_number(
    in_value numeric,
    in_precision integer,
    in_group_separator text,
    in_decimal_separator text,
    in_zero_presentation text
) RETURNS text AS $$
DECLARE
    raw text;
    integer_part text;
    fraction_part text;
    grouped text := '';
    first_group integer;
    position integer;
    negative boolean;
BEGIN
    IF in_precision IS NULL OR in_precision NOT BETWEEN 0 AND 15 THEN RAISE EXCEPTION 'Invalid presentation precision %', in_precision; END IF;
    IF in_value IS NULL THEN RETURN ''; END IF;
    IF in_value = 0 AND in_zero_presentation IS NOT NULL THEN RETURN in_zero_presentation; END IF;
    negative := in_value < 0;
    raw := round(abs(in_value), in_precision)::text;
    integer_part := split_part(raw, '.', 1);
    fraction_part := CASE WHEN in_precision = 0 THEN '' ELSE rpad(split_part(raw, '.', 2), in_precision, '0') END;
    IF in_group_separator = '' THEN
        grouped := integer_part;
    ELSE
        first_group := length(integer_part) % 3;
        IF first_group = 0 THEN first_group := least(3, length(integer_part)); END IF;
        grouped := left(integer_part, first_group);
        position := first_group + 1;
        WHILE position <= length(integer_part) LOOP
            grouped := grouped || in_group_separator || substr(integer_part, position, 3);
            position := position + 3;
        END LOOP;
    END IF;
    RETURN CASE WHEN negative THEN '-' ELSE '' END || grouped ||
        CASE WHEN in_precision = 0 THEN '' ELSE in_decimal_separator || fraction_part END;
END;
$$ LANGUAGE plpgsql IMMUTABLE PARALLEL SAFE;

CREATE OR REPLACE FUNCTION a_presentation_temporal(
    in_value timestamp without time zone,
    in_format jsonb
) RETURNS text AS $$
DECLARE
    part jsonb;
    component text;
    style text;
    names jsonb;
    result text := '';
    number_value integer;
    hour_value integer;
    hour_cycle text := in_format ->> 'hour_cycle';
BEGIN
    IF in_value IS NULL OR in_value = timestamp '0001-01-01 00:00:00' AND NOT (in_format ? 'show_empty') THEN RETURN ''; END IF;
    IF coalesce((in_format ->> 'iso')::integer, 0) = 1 THEN
        RETURN lpad(extract(year FROM in_value)::integer::text, 4, '0') || '-' ||
            lpad(extract(month FROM in_value)::integer::text, 2, '0') || '-' ||
            lpad(extract(day FROM in_value)::integer::text, 2, '0') || 'T' ||
            lpad(extract(hour FROM in_value)::integer::text, 2, '0') || ':' ||
            lpad(extract(minute FROM in_value)::integer::text, 2, '0') || ':' ||
            lpad(floor(extract(second FROM in_value))::integer::text, 2, '0') || '.' ||
            lpad((floor(extract(milliseconds FROM in_value))::integer % 1000)::text, 3, '0') || 'Z';
    END IF;
    FOR part IN SELECT value FROM jsonb_array_elements(in_format -> 'parts') LOOP
        IF part ? 'literal' THEN
            result := result || (part ->> 'literal');
            CONTINUE;
        END IF;
        component := part ->> 'component';
        style := coalesce(part ->> 'style', 'numeric');
        names := part -> 'names';
        CASE component
            WHEN 'year' THEN number_value := extract(year FROM in_value)::integer;
            WHEN 'month' THEN
                number_value := extract(month FROM in_value)::integer;
                IF names IS NOT NULL THEN result := result || coalesce(names ->> (number_value - 1), ''); CONTINUE; END IF;
            WHEN 'day' THEN number_value := extract(day FROM in_value)::integer;
            WHEN 'hour' THEN
                hour_value := extract(hour FROM in_value)::integer;
                number_value := CASE hour_cycle
                    WHEN 'h11' THEN hour_value % 12
                    WHEN 'h12' THEN CASE WHEN hour_value % 12 = 0 THEN 12 ELSE hour_value % 12 END
                    WHEN 'h24' THEN CASE WHEN hour_value = 0 THEN 24 ELSE hour_value END
                    ELSE hour_value
                END;
            WHEN 'minute' THEN number_value := extract(minute FROM in_value)::integer;
            WHEN 'second' THEN number_value := floor(extract(second FROM in_value))::integer;
            WHEN 'fractionalSecond' THEN
                result := result || left(lpad((floor(extract(milliseconds FROM in_value))::integer % 1000)::text, 3, '0'), style::integer);
                CONTINUE;
            WHEN 'dayPeriod' THEN
                result := result || coalesce(names ->> CASE WHEN extract(hour FROM in_value) < 12 THEN 0 ELSE 1 END, '');
                CONTINUE;
            WHEN 'quarter' THEN number_value := ((extract(month FROM in_value)::integer - 1) / 3) + 1;
            ELSE RAISE EXCEPTION 'Unsupported temporal presentation component %', component;
        END CASE;
        result := result || CASE WHEN style = '2-digit' THEN lpad((number_value % 100)::text, 2, '0') ELSE number_value::text END;
    END LOOP;
    RETURN result;
END;
$$ LANGUAGE plpgsql IMMUTABLE PARALLEL SAFE;

REVOKE ALL ON FUNCTION a_presentation_number(numeric, integer, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION a_presentation_number(numeric, integer, text, text, text) TO r1_runtime;
REVOKE ALL ON FUNCTION a_presentation_temporal(timestamp without time zone, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION a_presentation_temporal(timestamp without time zone, jsonb) TO r1_runtime;

DROP PROCEDURE IF EXISTS a_call_conf_publish_presentations CASCADE;
CREATE PROCEDURE a_call_conf_publish_presentations(in_types jsonb) AS
$$
DECLARE
    source_type record;
    presentation_part record;
    value_sql text;
    part_sql text;
    expression_sql text;
    required_sql text;
    body_sql text;
    function_oid oid;
    format_kind text;
    temporal_value_sql text;
BEGIN
    WITH targets AS MATERIALIZED (
        SELECT source.value ->> 'id' AS id,
               coalesce((source.value ->> 'reference_family')::boolean, false) AS family,
               ARRAY(SELECT jsonb_array_elements_text(source.value -> 'reference_type_ids')) AS ids
        FROM jsonb_array_elements(in_types) source(value)
        JOIN a_type_map t ON t.id = source.value ->> 'id' AND t.t_typ IN ('f', 'u')
    )
    UPDATE a_type_map tm SET reference_family = t.family, reference_type_ids = t.ids
    FROM targets t
    WHERE tm.id = t.id AND tm.t_typ IN ('f', 'u')
      AND (tm.reference_family, tm.reference_type_ids) IS DISTINCT FROM (t.family, t.ids);
    IF EXISTS (
        SELECT 1 FROM a_type_map tm CROSS JOIN unnest(tm.reference_type_ids) target(id)
        LEFT JOIN a_type_map actual ON actual.id = target.id AND actual.t_typ = 't'
        WHERE actual.id IS NULL
    ) THEN
        RAISE EXCEPTION 'Reference target map contains an unavailable table';
    END IF;
    FOR source_type IN
        SELECT tm.id, tm.typ, tm.type_name, c.reltype, source.value, key_field.field_name AS ref_field_name
          FROM jsonb_array_elements(in_types) source(value)
          JOIN a_type_map tm ON tm.id = source.value ->> 'id' AND tm.t_typ = 't'
          JOIN pg_class c ON c.oid = tm.class_oid
          JOIN a_type_field_map key_field ON key_field.owner_id = tm.id AND key_field.field_id = '-1'
         WHERE source.value ->> 't_typ' = 't'
         ORDER BY tm.id
    LOOP
        IF jsonb_typeof(source_type.value -> 'presentation_template') IS DISTINCT FROM 'array' THEN
            RAISE EXCEPTION 'Presentation template must be an array: %', source_type.type_name;
        END IF;
        -- Enum uses its standard description hook; its current wire template is empty.
        IF source_type.typ = 'md_enum' AND source_type.value -> 'presentation_template' <> '[]'::jsonb THEN
            RAISE EXCEPTION '%: presentation_template$ is not supported for md_enum or its descendants', source_type.type_name;
        END IF;
        IF EXISTS (
            SELECT 1 FROM jsonb_array_elements(source_type.value -> 'presentation_template') part(value)
            GROUP BY part.value ->> 'field_id' HAVING count(*) > 1
        ) THEN
            RAISE EXCEPTION 'Presentation template repeats a field: %', source_type.type_name;
        END IF;
        expression_sql := '';
        required_sql := '';
        FOR presentation_part IN
            SELECT part.value, part.ordinality, fm.field_name, fm.field_typ, fm.field_type_typ, fm.field_type_name, fm.use_for
              FROM jsonb_array_elements(source_type.value -> 'presentation_template') WITH ORDINALITY part(value, ordinality)
              LEFT JOIN a_type_field_map fm ON fm.owner_id = source_type.id AND fm.field_id = part.value ->> 'field_id'
             ORDER BY part.ordinality
        LOOP
            IF presentation_part.field_name IS NULL THEN
                RAISE EXCEPTION 'Presentation template field is unavailable: %.%', source_type.type_name,
                    presentation_part.value ->> 'field_id';
            END IF;
            format_kind := presentation_part.value #>> '{format,kind}';
            IF presentation_part.field_typ NOT IN ('a', 's') OR
               presentation_part.field_type_typ NOT IN ('md_string', 'md_number', 'md_boolean', 'md_temporal') THEN
                RAISE EXCEPTION '%.%: scalar-only representation requires an ordinary String, Number, Boolean or Temporal field',
                    source_type.type_name, presentation_part.field_name;
            END IF;
            IF jsonb_typeof(presentation_part.value -> 'prefix') IS DISTINCT FROM 'string' OR
               jsonb_typeof(presentation_part.value -> 'suffix') IS DISTINCT FROM 'string' THEN
                RAISE EXCEPTION '%.%: presentation prefix and suffix must be strings',
                    source_type.type_name, presentation_part.field_name;
            END IF;
            IF (presentation_part.value -> 'system') = '1'::jsonb AND
                    length(presentation_part.value ->> 'prefix') > 101 OR
               coalesce((presentation_part.value -> 'system') <> '1'::jsonb, true) AND
                    length(presentation_part.value ->> 'prefix') > 32 OR
               length(presentation_part.value ->> 'suffix') > 32 THEN
                RAISE EXCEPTION '%.%: presentation prefix exceeds its allowed length or suffix exceeds 32 characters',
                    source_type.type_name, presentation_part.field_name;
            END IF;
            IF presentation_part.value ? 'system' AND (
                jsonb_typeof(presentation_part.value -> 'system') IS DISTINCT FROM 'number' OR
                (presentation_part.value ->> 'system') <> '1' OR source_type.typ <> 'md_document' OR
                presentation_part.value ->> 'field_id' <> '-3'
            ) THEN
                RAISE EXCEPTION '%.%: invalid system presentation part', source_type.type_name, presentation_part.field_name;
            END IF;
            IF presentation_part.value ? 'optional' THEN
                IF jsonb_typeof(presentation_part.value -> 'optional') IS DISTINCT FROM 'number' OR
                   (presentation_part.value ->> 'optional') <> '1' THEN
                    RAISE EXCEPTION '%.%: presentation optional must be the number 1 or absent',
                        source_type.type_name, presentation_part.field_name;
                END IF;
            END IF;
            IF presentation_part.use_for IN ('for_item','for_folder') AND presentation_part.value -> 'optional' IS DISTINCT FROM '1'::jsonb THEN
                RAISE EXCEPTION '%.%: scoped presentation field must be optional', source_type.type_name, presentation_part.field_name;
            END IF;
            IF presentation_part.value - 'field_id' - 'prefix' - 'suffix' - 'optional' - 'system' - 'format' <> '{}'::jsonb THEN
                RAISE EXCEPTION '%.%: presentation part contains an unknown property',
                    source_type.type_name, presentation_part.field_name;
            END IF;
            IF presentation_part.field_type_typ = 'md_string' AND format_kind IS DISTINCT FROM 'string' OR
               presentation_part.field_type_typ = 'md_number' AND format_kind IS DISTINCT FROM 'number' OR
               presentation_part.field_type_typ = 'md_boolean' AND format_kind IS DISTINCT FROM 'boolean' OR
               presentation_part.field_type_typ = 'md_temporal' AND format_kind IS DISTINCT FROM 'temporal' THEN
                RAISE EXCEPTION '%.%: presentation format does not match the scalar type',
                    source_type.type_name, presentation_part.field_name;
            END IF;
            CASE format_kind
                WHEN 'string' THEN
                    value_sql := format('coalesce((r).%I::text, %L)', presentation_part.field_name, '');
                    IF presentation_part.field_type_name = 'sys_uuid' THEN
                        value_sql := format('coalesce(nullif(%s, %L), %L)', value_sql, '00000000-0000-0000-0000-000000000000', '');
                    END IF;
                WHEN 'boolean' THEN value_sql := format(
                    'CASE WHEN (r).%1$I IS NULL THEN %2$L WHEN (r).%1$I THEN %3$L ELSE %4$L END',
                    presentation_part.field_name, '', presentation_part.value #>> '{format,true_text}',
                    presentation_part.value #>> '{format,false_text}');
                WHEN 'number' THEN value_sql := format(
                    'a_presentation_number((r).%1$I::numeric, %2$s, %3$L, %4$L, %5$L)',
                    presentation_part.field_name,
                    (presentation_part.value #>> '{format,precision}')::integer,
                    presentation_part.value #>> '{format,group}',
                    presentation_part.value #>> '{format,decimal}',
                    presentation_part.value #>> '{format,zero}');
                WHEN 'temporal' THEN
                    temporal_value_sql := CASE presentation_part.value #>> '{format,temporal_kind}'
                        WHEN 'time' THEN format('(date %L + (r).%I::time)::timestamp', '0001-01-01', presentation_part.field_name)
                        ELSE format('(r).%I::timestamp', presentation_part.field_name)
                    END;
                    value_sql := format('a_presentation_temporal(%s, %L::jsonb)', temporal_value_sql,
                        (presentation_part.value -> 'format')::text);
                ELSE RAISE EXCEPTION 'Unsupported presentation format %.%: %', source_type.type_name,
                    presentation_part.field_name, format_kind;
            END CASE;
            part_sql := format('%L || (%s) || %L', presentation_part.value ->> 'prefix', value_sql,
                presentation_part.value ->> 'suffix');
            IF coalesce((presentation_part.value ->> 'optional')::integer, 0) = 1 THEN
                part_sql := format('CASE WHEN (%s) = %L THEN %L ELSE %s END', value_sql, '', '', part_sql);
            ELSE
                required_sql := required_sql || CASE WHEN required_sql = '' THEN '' ELSE ' OR ' END ||
                    format('(%s) = %L', value_sql, '');
            END IF;
            expression_sql := expression_sql || CASE WHEN expression_sql = '' THEN '' ELSE ' || ' END || part_sql;
        END LOOP;
        IF source_type.typ = 'md_enum' THEN
            SELECT fm.field_name INTO STRICT value_sql FROM a_type_field_map fm
             WHERE fm.owner_id = source_type.id AND fm.field_id = '-2'
               AND fm.field_type_typ = 'md_string';
            expression_sql := format('coalesce((r).%I::text, %L)', value_sql, '');
        END IF;
        expression_sql := CASE WHEN expression_sql = '' THEN quote_literal('')
            WHEN required_sql = '' THEN expression_sql
            ELSE format('CASE WHEN %s THEN %L ELSE %s END', required_sql, '', expression_sql) END;
        IF source_type.typ = 'md_exchange_plan' AND source_type.value -> 'node_default_presentation' = 'true'::jsonb THEN
            expression_sql := format('coalesce(nullif((%s), %L), %L)', expression_sql, '', '<>');
        END IF;
        body_sql := format('SELECT CASE WHEN (r).%I IS NULL THEN NULL ELSE (%s) END::%I.sys_string FROM (SELECT ($1).*) AS r',
            source_type.ref_field_name, expression_sql, current_schema());
        function_oid := a_publish_presentation(source_type.reltype,source_type.type_name,format(
            'CREATE OR REPLACE FUNCTION %1$I.presentation(%1$I.%2$I) RETURNS %1$I.sys_string ' ||
            'LANGUAGE sql STABLE SECURITY INVOKER ' ||
            'SET search_path = pg_catalog, %1$I, pg_temp SET DateStyle = %3$L SET TimeZone = %4$L BEGIN ATOMIC %5$s; END',
            current_schema(), source_type.type_name, 'ISO, YMD', 'UTC', body_sql));
        UPDATE a_type_map SET presentation_function_oid = function_oid
         WHERE id = source_type.id AND presentation_function_oid IS DISTINCT FROM function_oid;
    END LOOP;
    DELETE FROM a_presentation_cache c
     WHERE NOT EXISTS (SELECT FROM a_type_map t WHERE t.presentation_function_oid=c.function_oid);
END;
$$ LANGUAGE plpgsql;
