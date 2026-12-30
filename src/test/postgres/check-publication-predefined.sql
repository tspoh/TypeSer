-- Use a disposable, freshly published schema in search_path followed by app,pg_temp.
-- Load its unchanged Save to PG JSON into pg_temp.shadow_publication(source jsonb).
-- The fixture needs two populated enums with at least two values and no triggers.
BEGIN;
SET LOCAL plpgsql.check_asserts = on;
CREATE TEMP TABLE publication_updates(changed uuid);
CREATE FUNCTION pg_temp.publication_counter() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    INSERT INTO pg_temp.publication_updates VALUES (NEW."ref$");
    RETURN NEW;
END $$;
DO $test$
DECLARE
    ctx a_ctx;
    result a_result;
    response jsonb;
    payload jsonb := (SELECT source FROM pg_temp.shadow_publication);
    plain text;
    observer text;
    table_name text;
    plain_type jsonb;
    observer_id text;
    unmatched uuid;
    old_xmin xid;
    old_ctid tid;
    control uuid;
    edited uuid;
    restored boolean;
    description text;
    initial_version integer;
    original_comment text;
    new_comment text;
    observed bigint;
    total bigint;
BEGIN
    FOR table_name IN
        WITH populated AS MATERIALIZED (
            SELECT t->>'id' id FROM jsonb_array_elements(payload->'types') t
            WHERE jsonb_array_length(t->'predefined_values')>=2
        )
        SELECT m.type_name FROM a_type_map m JOIN pg_class c ON c.oid=m.class_oid
        WHERE m.typ='md_enum' AND m.t_typ='t' AND NOT c.relhastriggers AND NOT c.relhasrules
          AND EXISTS (SELECT FROM populated t WHERE t.id=m.id)
        ORDER BY m.id
    LOOP
        IF plain IS NULL THEN plain := table_name;
        ELSE observer := table_name; EXIT; END IF;
    END LOOP;
    ASSERT observer IS NOT NULL, 'Two populated enums required';
    SELECT t INTO STRICT plain_type FROM jsonb_array_elements(payload->'types') t
        JOIN a_type_map m ON m.id=t->>'id' WHERE m.type_name=plain;
    SELECT id INTO STRICT observer_id FROM a_type_map WHERE type_name=observer;
    ASSERT a_conf_unchanged_enums(jsonb_build_array(plain_type))=ARRAY[plain_type->>'id'],
        'Expected a plain enum eligible for the equality check';
    ASSERT cardinality(a_conf_unchanged_enums(jsonb_build_array(
        plain_type #- '{predefined_values,0}')))=0, 'A detached value escaped detection';
    ASSERT cardinality(a_conf_unchanged_enums(jsonb_build_array(jsonb_set(
        plain_type,'{predefined_values,0,fields,-16}','0.0'::jsonb))))=0,
        'Numeric equality bypassed integer validation';
    ASSERT cardinality(a_conf_unchanged_enums(jsonb_build_array(jsonb_set(
        plain_type,'{predefined_values,0,ref}','"invalid"'::jsonb))))=0,
        'A malformed reference escaped validation';
    SELECT id INTO STRICT ctx.current_user_ref FROM a_auth_user WHERE email='1@localhost' AND dba;
    ctx.real_user_ref:=ctx.current_user_ref; ctx.site:=a_runtime_site_ref(0::smallint);
    ctx.request_mode:='dba'; ctx.proc:='conf-save'; result.failed:=false;
    CALL a_set_user_context(ctx);
    EXECUTE format('SELECT "ref$",xmin,ctid FROM %I ORDER BY "ref$" LIMIT 1',plain)
        INTO STRICT control,old_xmin,old_ctid;
    EXECUTE format('SELECT "ref$","description$","version$" FROM %I ORDER BY "ref$" OFFSET 1 LIMIT 1',plain)
        INTO STRICT edited,description,initial_version;
    unmatched := ('00000000-0000-0000-0000-7fffffff'||right(plain_type->>'id',4))::uuid;
    EXECUTE format('INSERT INTO %I("ref$","description$","predefined_name$","version$")
        VALUES ($1,''Old'',''obsolete_test$'',0)',plain) USING unmatched;
    ASSERT cardinality(a_conf_unchanged_enums(jsonb_build_array(plain_type)))=0,
        'Extra named row was missed';
    EXECUTE format('UPDATE %I SET "description$"=$1,"version$"="version$"+1 WHERE "ref$"=$2',plain)
        USING CASE WHEN description='x' THEN 'y' ELSE 'x' END,edited;
    SELECT col_description(attrelid,attnum) INTO STRICT original_comment FROM pg_attribute
        WHERE attrelid=plain::regclass AND attname='description$';
    new_comment := regexp_replace(original_comment,':[^:]*$',
        CASE WHEN original_comment LIKE '%:No' THEN ':Auto' ELSE ':No' END);
    ASSERT original_comment IS DISTINCT FROM new_comment;
    EXECUTE format('COMMENT ON COLUMN %I."description$" IS %L',plain,new_comment);
    EXECUTE format('SELECT count(*) FROM %I',observer) INTO total;
    EXECUTE format('CREATE TRIGGER count_updates AFTER UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION pg_temp.publication_counter()',observer);
    ASSERT NOT observer_id=ANY(a_conf_unchanged_enums(payload->'types')), 'An observed enum was skipped';
    CALL a_call_conf(ctx,result,payload,response);
    ASSERT NOT result.failed, left(result.msg::text,450);
    EXECUTE format('SELECT xmin=$1 AND ctid=$2 FROM %I WHERE "ref$"=$3',plain)
        INTO STRICT restored USING old_xmin,old_ctid,control;
    ASSERT restored, 'An unchanged row was rewritten';
    EXECUTE format('SELECT "description$"=$1 AND "version$"=$3 FROM %I WHERE "ref$"=$2',plain)
        INTO STRICT restored USING description,edited,initial_version;
    ASSERT restored, 'A changed predefined description was not repaired';
    EXECUTE format('SELECT "predefined_name$" IS NULL FROM %I WHERE "ref$"=$1',plain)
        INTO STRICT restored USING unmatched;
    ASSERT restored, 'A detached row kept its predefined identity';
    ASSERT (SELECT col_description(attrelid,attnum)=original_comment FROM pg_attribute
        WHERE attrelid=plain::regclass AND attname='description$'), 'Column comment was not repaired';
    SELECT count(DISTINCT changed) INTO observed FROM pg_temp.publication_updates;
    ASSERT total >= 2 AND observed=total AND total=(SELECT count(*) FROM pg_temp.publication_updates),
        'An UPDATE trigger lost or duplicated events';
END $test$;
ROLLBACK;
