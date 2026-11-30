-- READ ONLY against an already published configuration; psql -v schema=<schema>.
BEGIN READ ONLY;
SET LOCAL search_path TO :"schema", pg_temp;
DO $test$
DECLARE
    fixture jsonb;
    expected jsonb;
    encoded jsonb;
    type_id text;
    raw_type_id text;
    expression text;
    passed integer := 0;
BEGIN
    SELECT id INTO STRICT type_id FROM a_type_map WHERE type_name = 'q_filter_right_value';
    raw_type_id := '2' || right(type_id, 4);
    FOR fixture, expected IN
        SELECT value, value FROM jsonb_array_elements(
            '[{"1":[2,0]},{"1":[3,""]},{"1":[1,0]},
              {"1":[0,"00000000-0000-0000-0000-000000000a2d"]},
              {"3":[]},{"3":[[2,0],[3,""]]}]'::jsonb)
        UNION ALL
        -- An ordinary q_field materializes its empty definition and zero binding.
        SELECT '{"2":{"1":[1]}}'::jsonb, '{"2":{"1":[1],"2":null,"3":0}}'::jsonb
    LOOP
        expression := a_conf_json_value_sql('field', type_id, 'a', fixture);
        EXECUTE 'SELECT ' || a_conf_full_json_expr(raw_type_id, expression, false) INTO encoded;
        IF encoded IS DISTINCT FROM expected THEN
            RAISE EXCEPTION 'Single-field round trip for %: expected %, got %', fixture, expected, encoded;
        END IF;
        passed := passed + 1;
    END LOOP;
    -- The physical domain must still reject multiple active alternatives.
    expression := a_conf_json_value_sql('field', type_id, 'a', '{"1":[2,0],"2":{"1":[1]}}');
    BEGIN
        EXECUTE 'SELECT ' || expression;
        RAISE EXCEPTION 'Multiple alternatives were accepted';
    EXCEPTION WHEN check_violation THEN passed := passed + 1;
    END;

    SELECT id INTO STRICT type_id FROM a_type_map WHERE type_name = 'q_filter';
    fixture := '{"5":[{"2":{"4":true}},{"-17":1,"1":{"4":false,"9":{"1":[2,0]}}}]}';
    expression := a_conf_json_value_sql('field', type_id, 'a', fixture);
    EXECUTE 'SELECT ' || a_conf_full_json_expr(type_id, expression, false) INTO encoded;
    IF (SELECT count(*) FROM jsonb_object_keys(encoded #> '{5,0}')) <> 1
        OR NOT (encoded #> '{5,0}') ? '2'
        OR (SELECT count(*) FROM jsonb_object_keys(encoded #> '{5,1}')) <> 2
        OR encoded #> '{5,1,-17}' IS DISTINCT FROM '1'::jsonb
        OR NOT (encoded #> '{5,1}') ? '1'
        OR encoded #> '{5,1,1,4}' IS DISTINCT FROM 'false'::jsonb THEN
        RAISE EXCEPTION 'Filter group/child identity was lost: %', encoded;
    END IF;
    passed := passed + 1;

    SELECT id INTO STRICT type_id FROM a_type_map WHERE type_name = 'q_order$items';
    expression := a_conf_json_value_sql('field', type_id, 'a', '{"2":{"1":false}}');
    EXECUTE 'SELECT ' || a_conf_full_json_expr('2' || right(type_id,4), expression, false) INTO encoded;
    IF encoded IS DISTINCT FROM '{"2":{"1":false}}'::jsonb THEN
        RAISE EXCEPTION 'Selected false auto-order was lost: %', encoded;
    END IF;
    passed := passed + 1;

    -- Read the same published settings codec used by the normal View API.
    SELECT id INTO STRICT type_id FROM a_type_map WHERE type_name = 'q_settings';
    FOR fixture IN EXECUTE 'SELECT ' || a_conf_full_json_expr(type_id, 'v.fixed_settings$', false) ||
        ' FROM md_dynamic_view v WHERE cardinality(((v.fixed_settings$).filter$).items$) > 0'
    LOOP
        IF (SELECT count(*) FROM jsonb_object_keys(fixture #> '{5,5,0}')) <> 1
            OR (SELECT count(*) FROM jsonb_object_keys(fixture #> '{5,5,0,1,9}')) <> 1
            OR (SELECT count(*) FROM jsonb_object_keys(fixture #> '{6,5,0}')) <> 1 THEN
            RAISE EXCEPTION 'Published filter/right value/order has inactive alternatives: %', fixture;
        END IF;
        passed := passed + 1;
    END LOOP;
    RAISE NOTICE 'PASS: % single-field codec cases', passed;
END;
$test$;
ROLLBACK;
