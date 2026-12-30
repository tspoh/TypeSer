-- Use a disposable published schema followed by app,pg_temp in search_path.
-- Load its matching Save to PG request into pg_temp.shadow_publication(source jsonb).
-- Requires two ordinary enums with standard fields and presentations.
BEGIN;
SET LOCAL plpgsql.check_asserts = on;
CREATE TEMP TABLE original_types ON COMMIT DROP AS
    SELECT m.id, m AS expected, m.xmin AS row_version, m.ctid AS row_location FROM a_type_map m;
CREATE TEMP TABLE original_fields ON COMMIT DROP AS
    SELECT f.owner_id, f.field_id, f AS expected, f.xmin AS row_version, f.ctid AS row_location
    FROM a_type_field_map f;

DO $test$
DECLARE
    types jsonb := (SELECT source->'types' FROM pg_temp.shadow_publication);
    type_rel oid := 'a_type_map'::regclass;
    field_rel oid := 'a_type_field_map'::regclass;
    first_enum a_type_map;
    second_enum a_type_map;
    ref_id text;
    orphan text;
    old_comment text;
BEGIN
    SELECT * INTO STRICT first_enum FROM a_type_map WHERE t_typ='t' AND typ='md_enum' ORDER BY id LIMIT 1;
    SELECT * INTO STRICT second_enum FROM a_type_map WHERE t_typ='t' AND typ='md_enum' ORDER BY id OFFSET 1 LIMIT 1;
    SELECT field_type_id INTO STRICT ref_id FROM a_type_field_map WHERE owner_id=first_enum.id AND field_id='-1';

    CALL a_call_conf_refresh_type_map();
    CALL a_call_conf_publish_presentations(types);
    ASSERT NOT EXISTS (
        SELECT FROM original_types s FULL JOIN a_type_map m USING (id)
        WHERE (s.row_version,s.row_location) IS DISTINCT FROM (m.xmin,m.ctid)
    ), 'An unchanged type or presentation binding was rewritten';
    ASSERT NOT EXISTS (
        SELECT FROM original_fields s FULL JOIN a_type_field_map f USING (owner_id,field_id)
        WHERE (s.row_version,s.row_location) IS DISTINCT FROM (f.xmin,f.ctid)
    ), 'An unchanged field was rewritten';

    EXECUTE format('ALTER TABLE %I RENAME COLUMN "description$" TO renamed_description',first_enum.type_name);
    CALL a_call_conf_refresh_type_map();
    ASSERT (SELECT field_name='renamed_description' FROM a_type_field_map
            WHERE owner_id=first_enum.id AND field_id='-2'), 'Physical rename missed';
    ASSERT (SELECT count(*) FROM original_fields s FULL JOIN a_type_field_map f USING (owner_id,field_id)
            WHERE (s.row_version,s.row_location) IS DISTINCT FROM (f.xmin,f.ctid))=1, 'Rename touched other fields';
    EXECUTE format('ALTER TABLE %I RENAME COLUMN renamed_description TO "description$"',first_enum.type_name);

    -- Simulate swapped unique names, a missing row, a stale key and corrupt derived bindings.
    UPDATE a_type_map SET type_name='temporary_swap_name' WHERE id=second_enum.id;
    UPDATE a_type_map SET type_name=second_enum.type_name, presentation_function_oid=0 WHERE id=first_enum.id;
    UPDATE a_type_map SET type_name=first_enum.type_name WHERE id=second_enum.id;
    UPDATE a_type_map SET reference_family=NOT reference_family, reference_type_ids=ARRAY['bad'] WHERE id=ref_id;
    UPDATE a_type_field_map SET field_name='description$' WHERE owner_id=first_enum.id AND field_id='-15';
    UPDATE a_type_field_map SET field_name='predefined_name$' WHERE owner_id=first_enum.id AND field_id='-2';
    UPDATE a_type_field_map SET field_id='obsolete' WHERE owner_id=second_enum.id AND field_id='-2';
    DELETE FROM a_type_field_map WHERE owner_id='1f830' AND field_id='-16';
    SELECT lpad(to_hex(i),4,'0') INTO STRICT orphan FROM generate_series(1,65535) i
        WHERE NOT EXISTS (SELECT FROM a_type_map WHERE id=lpad(to_hex(i),4,'0')) LIMIT 1;
    UPDATE a_type_map SET id=orphan WHERE id='f830';

    CALL a_call_conf_refresh_type_map();
    CALL a_call_conf_publish_presentations(types);
    ASSERT type_rel='a_type_map'::regclass AND field_rel='a_type_field_map'::regclass, 'A map was replaced';
    ASSERT NOT EXISTS (SELECT FROM original_types s FULL JOIN a_type_map m USING (id)
        WHERE s.expected IS DISTINCT FROM m), 'Type repair was incomplete';
    ASSERT NOT EXISTS (SELECT FROM original_fields s FULL JOIN a_type_field_map f USING (owner_id,field_id)
        WHERE s.expected IS DISTINCT FROM f), 'Field repair was incomplete';
    ASSERT NOT EXISTS (
        SELECT FROM original_types s JOIN a_type_map m USING (id)
        WHERE m.id NOT IN (first_enum.id,second_enum.id,ref_id,'f830')
          AND (s.row_version,s.row_location) IS DISTINCT FROM (m.xmin,m.ctid)
    ), 'Unrelated types were rewritten';

    -- A duplicate source identity must fail even if one of its rows still matches.
    SELECT col_description(first_enum.class_oid,attnum) INTO STRICT old_comment
        FROM a_type_field_map WHERE owner_id=first_enum.id AND field_id='-15';
    BEGIN
        EXECUTE format('COMMENT ON COLUMN %I."predefined_name$" IS %L',first_enum.type_name,
                       replace(old_comment,':-15:',':-2:'));
        CALL a_call_conf_refresh_type_map();
        RAISE EXCEPTION 'Accepted duplicate field identity';
    EXCEPTION WHEN unique_violation THEN NULL;
    END;
    ASSERT NOT EXISTS (SELECT FROM original_fields s FULL JOIN a_type_field_map f USING (owner_id,field_id)
        WHERE s.expected IS DISTINCT FROM f), 'A failed refresh leaked changes';
END $test$;
ROLLBACK;
