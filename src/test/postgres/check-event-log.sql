-- Read-only acceptance after Save to PG; pass an explicitly authorized schema with psql -v schema=<schema>.
BEGIN TRANSACTION READ ONLY;
SET LOCAL search_path = :"schema", pg_temp;
SELECT set_config('typeser.test_schema', :'schema', true);
DO $checks$
DECLARE
    enum_type record;
    mismatch boolean;
    union_id text;
    sample uuid := '12345678-1234-4123-8123-123456780000';
    extracted uuid;
BEGIN
    IF current_schema() IS DISTINCT FROM current_setting('typeser.test_schema') THEN RAISE EXCEPTION 'Expected explicitly selected schema'; END IF;
    SELECT id INTO STRICT union_id FROM a_type_map
     WHERE type_name = 'sys_event_log_object' AND typ = 'md_ref_union' AND t_typ = 'u';
    IF a_event_log_object_ref(NULL, NULL) IS NOT NULL OR
       a_event_log_object_ref('00000000-0000-0000-0000-000000000000', NULL) IS NOT NULL OR
       a_event_log_object_ref(sample, NULL) IS NOT NULL THEN
        RAISE EXCEPTION 'Audit projection did not return empty for an unavailable target/site';
    END IF;
    SELECT value INTO STRICT extracted
      FROM a_www_typed_reference_values(union_id, to_jsonb(sample), false) AS refs(value);
    IF extracted IS DISTINCT FROM sample THEN RAISE EXCEPTION 'Reference-union UUID was not collected'; END IF;
    IF EXISTS (SELECT 1 FROM a_www_typed_reference_values(union_id, 'null'::jsonb, false)) THEN
        RAISE EXCEPTION 'Empty reference union produced a reference';
    END IF;
    FOR enum_type IN
        SELECT tm.type_name, fm.field_name, fm.included_in_representation
        FROM a_type_map tm JOIN a_type_field_map fm ON fm.owner_id = tm.id AND fm.field_id = '-2'
        WHERE tm.typ = 'md_enum' AND tm.t_typ = 't'
    LOOP
        IF enum_type.included_in_representation IS DISTINCT FROM true THEN
            RAISE EXCEPTION 'Enum % description is not transported', enum_type.type_name;
        END IF;
        EXECUTE format('SELECT EXISTS (SELECT 1 FROM %I e WHERE presentation(e)::text IS DISTINCT FROM coalesce(e.%I::text, %L))',
            enum_type.type_name, enum_type.field_name, '') INTO mismatch;
        IF mismatch THEN RAISE EXCEPTION 'Enum % server caption mismatch', enum_type.type_name; END IF;
    END LOOP;
    RAISE NOTICE 'Event-log projection, reference-union transport and enum SQL checks passed';
END;
$checks$;
-- Exercise the empty-target branch with the actual low-authority execution role.
SET LOCAL ROLE r1_runtime;
DO $runtime_checks$
BEGIN
    IF a_event_log_object_ref('12345678-1234-4123-8123-123456780000'::uuid, '{}'::jsonb) IS NOT NULL THEN
        RAISE EXCEPTION 'Unavailable audit target must be empty under r1_runtime';
    END IF;
END;
$runtime_checks$;
ROLLBACK;
