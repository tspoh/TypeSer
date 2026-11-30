-- D01 regression. Run only during Save to PG for a disposable test configuration
-- by temporarily appending this file to an OnConfigurationSaved handler.
-- Uses the installed compiler and its real publication descriptors; leaves no objects/data.
DO $review_shadow$
DECLARE
    expression text;
    input_json jsonb;
    actual_json jsonb;
    expected_json jsonb;
    vector jsonb;
BEGIN
    CREATE TYPE pg_temp.review_d01_leaf_old AS (values text[]);
    CREATE TYPE pg_temp.review_d01_leaf_new AS (values text[]);
    CREATE TYPE pg_temp.review_d01_middle_old AS (items pg_temp.review_d01_leaf_old[]);
    CREATE TYPE pg_temp.review_d01_middle_new AS (items pg_temp.review_d01_leaf_new[]);
    CREATE TYPE pg_temp.review_d01_root_old AS (groups pg_temp.review_d01_middle_old[]);
    CREATE TYPE pg_temp.review_d01_root_new AS (groups pg_temp.review_d01_middle_new[]);
    CREATE TYPE pg_temp.review_d01_source AS (rows pg_temp.review_d01_root_old[]);

    INSERT INTO pg_temp.tmp_types (id, t_typ, old_typ, new_typ, old_name, new_name, attributes, affected)
    VALUES
      ('review_d01_text', 'd', 'md_string', 'md_string', 'text', 'text', '{}', false),
      ('review_d01_leaf', 'c', 'md_memory_object', 'md_memory_object', 'review_d01_leaf_old', 'review_d01_leaf_new',
       ARRAY[ROW('t', '1', 'values', 'review_d01_text', 'values', 'review_d01_text')::a_conf_attrs_restruct], false),
      ('review_d01_middle', 'c', 'md_memory_object', 'md_memory_object', 'review_d01_middle_old', 'review_d01_middle_new',
       ARRAY[ROW('t', '1', 'items', 'review_d01_leaf', 'items', 'review_d01_leaf')::a_conf_attrs_restruct], false),
      ('review_d01_root', 'c', 'md_memory_object', 'md_memory_object', 'review_d01_root_old', 'review_d01_root_new',
       ARRAY[ROW('t', '1', 'groups', 'review_d01_middle', 'groups', 'review_d01_middle')::a_conf_attrs_restruct], false);

    expression := a_conf_shadow_convert_expr('source.value', 'review_d01_root', 'review_d01_root', true, 'D01');
    FOR vector IN SELECT value FROM jsonb_array_elements($vectors$[
      null,
      [],
      [null],
      [{"groups":null},{"groups":[]}],
      [{"groups":[null,{"items":null},{"items":[]}]}],
      [{"groups":[{"items":[{"values":["a1","a2"]},{"values":["a3"]}]}]},
       {"groups":[{"items":[{"values":["b1"]},{"values":["b2","b3","b4"]}]},
                  {"items":[null,{"values":[]},{"values":null},{"values":["c1",null,"c3"]}]}]}]
    ]$vectors$::jsonb)
    LOOP
        input_json := jsonb_build_object('rows', vector);
        EXECUTE format(
          'WITH source AS (SELECT (jsonb_populate_record(NULL::pg_temp.review_d01_source, $1)).rows AS value) ' ||
          'SELECT to_jsonb(%s), to_jsonb(source.value) FROM source', expression)
        INTO actual_json, expected_json USING input_json;
        IF actual_json IS DISTINCT FROM expected_json THEN
            RAISE EXCEPTION 'D01 nested array mismatch: input %, expected %, actual %', vector, expected_json, actual_json;
        END IF;
    END LOOP;
    DELETE FROM pg_temp.tmp_types WHERE id IN ('review_d01_text','review_d01_leaf','review_d01_middle','review_d01_root');
    DROP TYPE pg_temp.review_d01_source;
    DROP TYPE pg_temp.review_d01_root_old;
    DROP TYPE pg_temp.review_d01_root_new;
    DROP TYPE pg_temp.review_d01_middle_old;
    DROP TYPE pg_temp.review_d01_middle_new;
    DROP TYPE pg_temp.review_d01_leaf_old;
    DROP TYPE pg_temp.review_d01_leaf_new;
END;
$review_shadow$;
