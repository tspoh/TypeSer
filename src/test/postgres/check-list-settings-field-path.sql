-- Run with psql -X -v ON_ERROR_STOP=1 -v schema=<published-schema> -f src/test/postgres/check-list-settings-field-path.sql
BEGIN READ ONLY;
SET LOCAL search_path = :"schema", pg_temp;

DO $checks$
DECLARE
    ordinary jsonb;
    definition uuid := '00000000-0000-0000-0000-000000010901';
    field jsonb;
    characteristic jsonb;
    plan jsonb;
    resolved jsonb;
BEGIN
    FOREACH ordinary IN ARRAY ARRAY['{"1":[1]}'::jsonb, '{"1":[1],"2":null}',
                                    '{"1":[1],"3":0}', '{"1":[1],"2":null,"3":0}'] LOOP
        IF a_list_settings_field_path(ordinary) IS DISTINCT FROM '[1]'::jsonb THEN
            RAISE EXCEPTION 'Ordinary field lost its numeric path: %', ordinary;
        END IF;
    END LOOP;

    field := jsonb_build_object('1', jsonb_build_array(-1), '2', definition, '3', 7);
    characteristic := jsonb_build_object('path', jsonb_build_array(-1), 'definition', definition, 'binding', 7);
    IF a_list_settings_field_path(field) IS DISTINCT FROM characteristic THEN
        RAISE EXCEPTION 'Characteristic lost its definition or binding';
    END IF;
    FOREACH field IN ARRAY ARRAY[field - '2', field - '3', '{"1":[-1],"2":null,"3":"0"}'::jsonb] LOOP
        characteristic := a_list_settings_field_path(field);
        IF jsonb_typeof(characteristic) IS DISTINCT FROM 'object' THEN
            RAISE EXCEPTION 'Incomplete characteristic was accepted as an ordinary field: %', field;
        END IF;
        plan := '{}';
        BEGIN
            CALL a_list_resolve_path('{}', characteristic, plan, resolved);
        EXCEPTION WHEN raise_exception THEN
            IF SQLERRM = 'Characteristic list field is unavailable' THEN CONTINUE; END IF;
            RAISE;
        END;
        RAISE EXCEPTION 'Incomplete characteristic was accepted: %', field;
    END LOOP;
END;
$checks$;
ROLLBACK;
