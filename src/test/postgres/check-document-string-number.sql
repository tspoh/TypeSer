-- Exercise the installed numbering routines with an eleven-character document domain.
-- All metadata, rows and candidate tables are rolled back.
BEGIN;
CREATE SCHEMA numbering_test;
SET LOCAL search_path = numbering_test, demo_typeser, pg_temp;
CREATE DOMAIN document_number AS varchar(11);
CREATE TABLE documents ("ref$" uuid PRIMARY KEY, "code$" document_number, "date$" timestamp);
CREATE TEMP TABLE candidate (LIKE documents);
CREATE TABLE a_type_map (id text, class_oid oid, type_name text, typ text, numbering_scope text);
INSERT INTO a_type_map VALUES ('test', 'documents'::regclass, 'documents', 'md_document', 'year');
CREATE FUNCTION pg_temp.save_number(manual text, stamp timestamp, prefix text DEFAULT NULL) RETURNS text
LANGUAGE plpgsql AS $save$
DECLARE obj uuid := gen_random_uuid(); assigned text;
BEGIN
    TRUNCATE candidate;
    INSERT INTO candidate VALUES (obj, CASE WHEN prefix IS NULL THEN manual
        ELSE a_next_document_number('test', stamp, prefix) END, stamp);
    CALL a_number_candidate('test', obj, 'candidate'::regclass);
    INSERT INTO documents SELECT * FROM candidate RETURNING "code$" INTO assigned;
    RETURN assigned;
END;
$save$;
DO $numbers$
DECLARE stamp timestamp := '2137-02-01'; expected text; manual text; prefix text; got text; old_ref uuid := gen_random_uuid();
BEGIN
    FOR manual, prefix, expected IN SELECT * FROM (VALUES
        (NULL::text,NULL::text,'00000000001'), (NULL,NULL,'00000000002'),
        ('00000000009',NULL,'00000000009'), (NULL,NULL,'00000000010'),
        (NULL,'TS-','TS-00000001'), ('TS-00000007',NULL,'TS-00000007'),
        (NULL,'TS-','TS-00000008'), ('MANUAL',NULL,'MANUAL')) v
    LOOP
        got := pg_temp.save_number(manual,stamp,prefix);
        IF got IS DISTINCT FROM expected THEN RAISE EXCEPTION 'Expected %, got %', expected,got; END IF;
    END LOOP;
    IF pg_temp.save_number(NULL,stamp + interval '1 year') <> '00000000001' THEN RAISE EXCEPTION 'Year reset'; END IF;
    BEGIN
        PERFORM pg_temp.save_number('TS-00000007',stamp);
        RAISE EXCEPTION 'Duplicate accepted';
    EXCEPTION WHEN raise_exception THEN
        IF SQLERRM NOT LIKE 'e:Object code is already in use%' THEN RAISE; END IF;
    END;
    -- Some pre-release warehouse records already shared a manually assigned number.
    INSERT INTO documents VALUES (old_ref, 'TS-00000007', stamp);
    TRUNCATE candidate;
    INSERT INTO candidate VALUES (old_ref, 'TS-00000007', stamp + interval '1 day');
    CALL a_number_candidate('test', old_ref, 'candidate'::regclass);
    UPDATE candidate SET "code$" = 'TS-00000008';
    BEGIN
        CALL a_number_candidate('test', old_ref, 'candidate'::regclass);
        RAISE EXCEPTION 'Renumbering into a duplicate was accepted';
    EXCEPTION WHEN raise_exception THEN
        IF SQLERRM NOT LIKE 'e:Object code is already in use%' THEN RAISE; END IF;
    END;
    UPDATE candidate SET "code$" = '00000000001', "date$" = stamp + interval '1 year';
    BEGIN
        CALL a_number_candidate('test', old_ref, 'candidate'::regclass);
        RAISE EXCEPTION 'Moving a duplicate into another period was accepted';
    EXCEPTION WHEN raise_exception THEN
        IF SQLERRM NOT LIKE 'e:Object code is already in use%' THEN RAISE; END IF;
    END;
    stamp := stamp + interval '2 years';
    PERFORM pg_temp.save_number('7',stamp);
    IF pg_temp.save_number(NULL,stamp) <> '8' THEN RAISE EXCEPTION 'Short manual number'; END IF;
    PERFORM pg_temp.save_number('TS-19',stamp);
    IF pg_temp.save_number(NULL,stamp,'TS-') <> 'TS-20' THEN RAISE EXCEPTION 'Short prefixed number'; END IF;
    stamp := stamp + interval '1 year';
    PERFORM pg_temp.save_number('99999999999',stamp);
    BEGIN
        PERFORM pg_temp.save_number(NULL,stamp);
        RAISE EXCEPTION 'Number was truncated';
    EXCEPTION WHEN raise_exception THEN
        IF SQLERRM NOT LIKE 'e:The document number series is full%' THEN RAISE; END IF;
    END;
END;
$numbers$;
ROLLBACK;
