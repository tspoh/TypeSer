-- Install shared SQL helpers for identifiers and other runtime operations.
DROP FUNCTION IF EXISTS a_uuid_v7 CASCADE;
CREATE FUNCTION a_uuid_v7(table_id a_table_id_domain)
RETURNS uuid
AS $$
DECLARE
    unix_ts_ms bigint;
    ts_hex text;
    rand_a bigint;
    rand_b bigint;
    rand_hex text;
    uuid_str text;
BEGIN

    unix_ts_ms := floor(extract(epoch FROM clock_timestamp()) * 1000);
    ts_hex := lpad(to_hex(unix_ts_ms), 12, '0');


    rand_a := floor(random() * (1::bigint << 32));
    rand_b := floor(random() * (1::bigint << 32));

    rand_hex := lpad(to_hex(rand_a), 8, '0') || lpad(to_hex(rand_b), 8, '0');


    uuid_str :=
        substr(ts_hex, 1, 8) || '-' ||        -- time_hi
        substr(ts_hex, 9, 4) || '-' ||        -- time_lo
        '7' || substr(rand_hex, 1, 3) || '-' || -- version = 7xxx
        '8' || substr(rand_hex, 4, 3) || '-' || -- variant = 8xxx
        substr(rand_hex, 7, 8) || --xxxxxxxx
        table_id;



    RETURN uuid_str::uuid;
END;
$$ LANGUAGE plpgsql;

DROP FUNCTION IF EXISTS a_jsonb_scalar_to_text(jsonb) CASCADE;

CREATE FUNCTION a_jsonb_scalar_to_text(v jsonb)
RETURNS text
AS
$$
BEGIN
    IF jsonb_typeof(v) NOT IN ('string', 'number', 'boolean') THEN
        RAISE EXCEPTION
            'Expected jsonb string, number, or boolean, got %. value=%',
            jsonb_typeof(v),
            v;
    END IF;

    RETURN v #>> '{}';
END;
$$ LANGUAGE plpgsql IMMUTABLE;

DROP FUNCTION IF EXISTS a_message_wire(text, text, integer[]) CASCADE;
CREATE FUNCTION a_message_wire(kind text, message_text text, field_path integer[] DEFAULT NULL)
RETURNS text
AS
$$
DECLARE
    payload jsonb := jsonb_build_object('v', 1, 'text', coalesce(message_text, ''));
BEGIN
    IF kind NOT IN ('e', 'w', 'i', 'm', 'd') THEN
        RAISE EXCEPTION 'Unsupported client message kind: %', kind;
    END IF;
    IF field_path IS NOT NULL THEN
        payload := payload || jsonb_build_object('path', to_jsonb(field_path));
    END IF;
    RETURN kind || ':' || payload::text;
END;
$$ LANGUAGE PLPGSQL IMMUTABLE;

DROP PROCEDURE if exists a_log_info cascade;
CREATE PROCEDURE a_log_info(in out log text[], in message_text text, in field_path integer[] DEFAULT NULL) AS
$$
BEGIN
    log := array_append(log, a_message_wire('i', message_text, field_path));
END;
$$ LANGUAGE PLPGSQL;

DROP PROCEDURE if exists a_log_warning cascade;
CREATE PROCEDURE a_log_warning(in out log text[], in message_text text, in field_path integer[] DEFAULT NULL) AS
$$
BEGIN
    log := array_append(log, a_message_wire('w', message_text, field_path));
END;
$$ LANGUAGE PLPGSQL;

DROP PROCEDURE if exists a_log_message cascade;
CREATE PROCEDURE a_log_message(in out log text[], in message_text text, in field_path integer[] DEFAULT NULL) AS
$$
BEGIN
    log := array_append(log, a_message_wire('m', message_text, field_path));
END;
$$ LANGUAGE PLPGSQL;

DROP PROCEDURE if exists a_log_error cascade;
CREATE PROCEDURE a_log_error(in out log text[], in out failed bool, in message_text text, in field_path integer[] DEFAULT NULL) AS
$$
BEGIN
    failed := true;
    log := array_append(log, a_message_wire('e', message_text, field_path));
END;
$$ LANGUAGE PLPGSQL;

DROP PROCEDURE if exists a_log_debug cascade;
CREATE PROCEDURE a_log_debug(inout log text[], in is_debug bool, in message_text text, in field_path integer[] DEFAULT NULL) AS
$$
BEGIN
    if is_debug then log := array_append(log, a_message_wire('d', message_text, field_path)); end if;
END;
$$ LANGUAGE PLPGSQL;

-- Boolean return type allows this exception-only function in RLS CASE expressions.
CREATE OR REPLACE FUNCTION a_raise_error(message_text text)
RETURNS boolean
AS $$
BEGIN
    RAISE EXCEPTION USING MESSAGE = 'e:' || coalesce(message_text, '');
END;
$$ LANGUAGE plpgsql VOLATILE;

CREATE OR REPLACE PROCEDURE a_log_exception(
    INOUT log text[], INOUT failed boolean, IN is_debug boolean,
    IN error_state text, IN error_message text,
    IN fallback_message text DEFAULT 'Unknown DB Error'
) AS $$
BEGIN
    IF left(error_message, 2) = 'e:' THEN
        failed := true;
        log := array_append(log, error_message);
    ELSE
        CALL a_log_debug(log, is_debug, 'SQL Error:' || error_state || '-' || error_message);
        CALL a_log_error(log, failed, fallback_message);
    END IF;
END;
$$ LANGUAGE plpgsql;

DROP FUNCTION IF EXISTS a_client_messages(text[], boolean) CASCADE;
CREATE FUNCTION a_client_messages(in_messages text[], in_is_debug boolean)
RETURNS text[]
AS
$$
    SELECT coalesce(
        array_agg(entry.message ORDER BY entry.ordinality),
        ARRAY[]::text[]
    )
    FROM unnest(coalesce(in_messages, ARRAY[]::text[])) WITH ORDINALITY AS entry(message, ordinality)
    WHERE coalesce(in_is_debug, false)
       OR left(coalesce(entry.message, ''), 2) <> 'd:';
$$ LANGUAGE sql IMMUTABLE;


drop function if exists a_domain_normalize;
create function a_domain_normalize(p_base_type text,p_checks text[])
returns text[]
language plpgsql
as $$
declare
    v_base_type   text;
    v_checks      text[];
    v_complete    boolean := false;
begin
    if p_base_type is null then return '{}'::text[];  end if;
    -- DROP would retain locks on every probe domain, array and constraint
    -- until publication commits. Roll back just the probe. PL/pgSQL retains
    -- the normalized values in local variables across this subtransaction.
    begin
        execute format('create domain pg_temp.__tmp_domain_norm as %s %s',
            p_base_type, array_to_string(p_checks, E'\n'));
        select format_type(t.typbasetype, t.typtypmod),
               coalesce((select array_agg(pg_get_constraintdef(c.oid, true) order by c.conname)
                         from pg_constraint c where c.contypid = t.oid and c.contype = 'c'), '{}'::text[])
          into strict v_base_type, v_checks
          from pg_type t
         where t.typnamespace = pg_my_temp_schema() and t.typname = '__tmp_domain_norm';
        v_complete := true;
        raise sqlstate 'P0D01';
    exception when sqlstate 'P0D01' then
        if not v_complete then raise; end if;
    end;
    return array[v_base_type] || v_checks;

end;
$$;

DROP FUNCTION IF EXISTS a_hex4_to_int(text) CASCADE;

CREATE FUNCTION a_hex4_to_int(v text)
RETURNS integer
AS
$$
DECLARE
    i integer;
    ch text;
    n integer;
    result integer := 0;
BEGIN
    IF v IS NULL OR length(v) <> 4 OR v !~ '^[0-9a-f]{4}$' THEN
        RAISE EXCEPTION 'Expected 4 hex chars, got %', v;
    END IF;

    FOR i IN 1..4 LOOP
        ch := substr(v, i, 1);
        n := strpos('0123456789abcdef', ch) - 1;

        IF n < 0 THEN
            RAISE EXCEPTION 'Invalid hex char %. value=%', ch, v;
        END IF;

        result := result * 16 + n;
    END LOOP;

    RETURN result;
END;
$$ LANGUAGE plpgsql IMMUTABLE;

DROP FUNCTION IF EXISTS a_pg_type_id_to_json(text) CASCADE;

CREATE FUNCTION a_pg_type_id_to_json(v text)
RETURNS jsonb
AS
$$
DECLARE
    code integer;
BEGIN
    IF v IS NULL OR v = '' THEN
        RETURN 'null'::jsonb;
    END IF;
    IF v !~ '^([0-9a-f]{4}|1[0-9a-f]{4})$' THEN
        RAISE EXCEPTION 'Expected public PostgreSQL type id, got %', v;
    END IF;
    code := a_hex4_to_int(right(v, 4));
    IF code >= 32768 THEN
        code := code - 65536;
    END IF;
    RETURN to_jsonb(code);
END;
$$ LANGUAGE plpgsql IMMUTABLE;

DROP FUNCTION IF EXISTS a_pg_type_id_array_to_json(text[]) CASCADE;

CREATE FUNCTION a_pg_type_id_array_to_json(v text[])
RETURNS jsonb
AS
$$
    SELECT CASE
        WHEN v IS NULL THEN NULL
        ELSE coalesce(
            (
                SELECT jsonb_agg(a_pg_type_id_to_json(item.value) ORDER BY item.ordinality)
                FROM unnest(v) WITH ORDINALITY AS item(value, ordinality)
            ),
            '[]'::jsonb
        )
    END;
$$ LANGUAGE sql IMMUTABLE;
