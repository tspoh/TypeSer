-- Run with the installed configuration first in search_path.
BEGIN;
DO $test$
DECLARE
    ctx a_ctx;
    result a_result;
    response jsonb;
    base text;
    precision_value integer;
    maximum numeric;
    unit numeric;
BEGIN
    ctx.proc := 'conf-save';
    FOREACH base IN ARRAY ARRAY['numeric(16,0)', 'numeric(28,2)', 'numeric(15,16)', 'numeric(0,0)', 'numeric', 'real'] LOOP
        BEGIN
            result := NULL;
            CALL a_call_conf(ctx, result, jsonb_build_object('schema_name', current_schema(), 'types', jsonb_build_array(
                jsonb_build_object('id','1f100','typ','md_number','t_typ','d','new_name','invalid_number','new_base',base))), response);
            IF result.failed IS DISTINCT FROM true OR position('Invalid md_number domain ' || base IN coalesce(result.msg::text,'')) = 0 THEN
                RAISE EXCEPTION 'Expected qualifier rejection for %, got %', base, result.msg USING ERRCODE='XX000';
            END IF;
        EXCEPTION WHEN invalid_parameter_value THEN
            IF position('Invalid md_number domain ' || base IN SQLERRM) <> 1 THEN RAISE; END IF;
        END;
    END LOOP;
    IF (SELECT format_type(typbasetype, typtypmod) FROM pg_type WHERE oid='sys_any_number'::regtype)
       IS DISTINCT FROM 'numeric(15,5)' OR
       (SELECT typbasetype FROM pg_type WHERE oid='sys_integer'::regtype) IS DISTINCT FROM 'integer'::regtype THEN
        RAISE EXCEPTION 'Unexpected built-in number domain';
    END IF;
    BEGIN
        PERFORM a_presentation_number(1, 16, '', '.', NULL);
        RAISE EXCEPTION 'Precision 16 was accepted' USING ERRCODE='XX000';
    EXCEPTION WHEN raise_exception THEN
        IF SQLERRM <> 'Invalid presentation precision 16' THEN RAISE; END IF;
    END;
    FOR precision_value IN 0..15 LOOP
        unit := power(10::numeric, -precision_value);
        maximum := 999999999999999 * unit;
        IF a_presentation_number(maximum, precision_value, '', '.', NULL)::numeric <> maximum OR
           a_presentation_number(maximum - unit, precision_value, '', '.', NULL)::numeric <> maximum - unit THEN
            RAISE EXCEPTION 'Incorrect presentation at numeric(15,%)', precision_value;
        END IF;
    END LOOP;
END;
$test$;
ROLLBACK;
