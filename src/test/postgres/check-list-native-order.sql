-- Run with ON_ERROR_STOP after publishing a configuration with the standard scalar types.
-- Compare compiled native windows against the old rank+value order at every row.
BEGIN;
SET LOCAL plpgsql.check_asserts = on;
CREATE TEMP TABLE order_fixture(id uuid PRIMARY KEY, caption text) ON COMMIT DROP;
INSERT INTO order_fixture
SELECT ('00000000-0000-0000-0000-'||lpad(i::text,12,'0'))::uuid, caption
FROM unnest(ARRAY['b',NULL,'A','b','a ',NULL,'z','']) WITH ORDINALITY t(caption,i);
DO $test$
DECLARE
    scalar_id text;
    plan jsonb;
    terms jsonb;
    ordering text;
    direction_id text;
    window_spec jsonb;
    query_sql text;
    response jsonb;
    expected jsonb;
    actual jsonb;
    ids uuid[];
    first_row integer;
    last_row integer;
    n integer;
BEGIN
    SELECT id INTO STRICT scalar_id FROM a_type_map WHERE typ='md_string' ORDER BY id LIMIT 1;
    FOR dir IN 1..2 LOOP
        direction_id := '00000000-0000-0000-0000-0000000'||dir||a_www_type_suffix_from_code(-1188);
        plan := jsonb_build_object('paths',jsonb_build_object('[-2]',
            jsonb_build_object('expr','r.caption','type',scalar_id,'role','s')));
        CALL a_list_compile_order('{}'::jsonb,
            jsonb_build_object('5',jsonb_build_array(jsonb_build_object('1',jsonb_build_object(
                '1',direction_id,'2',true,'4','{"1":[-2]}'::jsonb)))),plan,ordering);
        terms := (plan->'order_terms') ||
            '[{"expr":"r.id","slot":"key","direction":" ASC","native_type":"uuid"}]'::jsonb;
        ASSERT terms #>> '{0,redundant_rank}' = 'true' AND ordering NOT LIKE '%CASE%';
        EXECUTE format('SELECT array_agg(r.id ORDER BY (%s)%s, (%s)%s, r.id) FROM order_fixture r',
            terms#>>'{0,expr}',terms#>>'{0,direction}',terms#>>'{1,expr}',terms#>>'{1,direction}') INTO ids;
        FOR m IN 1..5 LOOP
            FOR pos IN 1..CASE WHEN m < 3 THEN 1 ELSE cardinality(ids) END LOOP
                window_spec := jsonb_build_object('1','00000000-0000-0000-0000-0000000'||m||
                    a_www_type_suffix_from_code(-1430),'4',3);
                IF m >= 3 THEN window_spec := window_spec || jsonb_build_object('2',ids[pos]); END IF;
                IF m = 3 THEN window_spec := window_spec || '{"5":1}'::jsonb; END IF;
                first_row := greatest(1,CASE m WHEN 1 THEN 1 WHEN 2 THEN cardinality(ids)-2
                    WHEN 3 THEN pos-1 WHEN 4 THEN pos-3 ELSE pos+1 END);
                last_row := CASE m WHEN 1 THEN 3 WHEN 2 THEN cardinality(ids)
                    WHEN 3 THEN pos+1 WHEN 4 THEN pos-1 ELSE pos+3 END;
                expected := to_jsonb(ids[first_row:last_row]);
                query_sql := a_list_window_query(window_spec,'order_fixture r','true',
                    'to_jsonb(r.id)','to_jsonb(r.id)','true','to_jsonb(r.caption)','NULL::jsonb',terms,true);
                EXECUTE query_sql INTO n,response;
                SELECT coalesce(jsonb_agg(v->'key' ORDER BY i),'[]'::jsonb) INTO actual
                FROM jsonb_array_elements(response->'rows') WITH ORDINALITY t(v,i);
                ASSERT actual = expected AND n = jsonb_array_length(expected),
                    format('direction %s mode %s anchor %s: %s vs %s',dir,m,pos,actual,expected);
                ASSERT m < 3 OR (response#>>'{window,4}')::integer = pos-1;
                IF dir=1 AND m IN (4,5) THEN
                    query_sql := format('WITH base AS NOT MATERIALIZED (
                        SELECT (%s) AS __o1,id AS __o2 FROM order_fixture r
                    ) SELECT coalesce(jsonb_agg(q.__o2 ORDER BY q.__o1 NULLS FIRST,q.__o2),''[]''::jsonb)
                      FROM base a CROSS JOIN LATERAL (%s) q WHERE a.__o2=$1',
                        terms#>>'{1,expr}',a_choice_text_candidates(true,m=4));
                    EXECUTE query_sql INTO actual USING ids[pos];
                    ASSERT actual=(CASE WHEN m=4 THEN to_jsonb(ids[1:pos-1])
                        ELSE to_jsonb(ids[pos+1:cardinality(ids)]) END), 'Choice anchor lost or duplicated rows';
                END IF;
            END LOOP;
        END LOOP;
    END LOOP;
END $test$;
ROLLBACK;
