-- Install src/test/fixtures/install-wide-view.mjs into a disposable empty_template first.
-- Capture the JSON lines with psql -XqAt to exercise the client decoder.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL search_path = empty_template, pg_temp;
SET LOCAL plpgsql.check_asserts = on;
SET LOCAL client_min_messages = warning;

CREATE TEMP TABLE wide_answers(n integer, operation text, reply jsonb) ON COMMIT DROP;
CREATE FUNCTION pg_temp.wide_query(actor a_ctx, request jsonb, operation text)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE res a_result; reply jsonb;
BEGIN
    res.failed := false;
    CALL a_call_www_view_query(actor,res,request,reply);
    IF res.failed OR reply IS NULL THEN RAISE EXCEPTION 'Wide % failed: %',operation,res.msg; END IF;
    INSERT INTO wide_answers VALUES (jsonb_array_length(request->'2'),operation,reply);
    RETURN reply;
END $$;

DO $wide$
DECLARE
    actor a_ctx;
    res a_result;
    doc jsonb;
    saved jsonb;
    columns_json jsonb;
    flags jsonb;
    expected jsonb;
    req jsonb;
    reply jsonb;
    tree jsonb;
    grouped jsonb;
    head jsonb;
    n integer;
    window_req constant jsonb := '{"6":{"1":"00000000-0000-0000-0000-00000001fa6a","4":1000}}';
BEGIN
    FOREACH n IN ARRAY ARRAY[99,100,101,201] LOOP
        EXECUTE 'SELECT ' || a_conf_json_projection(ARRAY(
            SELECT CASE WHEN i IN (100,101,200) THEN 'NULL'
                        WHEN i IN (99,201) THEN 'jsonb_build_array(1, 2)'
                        ELSE i::text END FROM generate_series(1,n) AS seq(i) ORDER BY seq.i
        )) INTO reply;
        SELECT jsonb_agg(CASE WHEN i IN (100,101,200) THEN 'null'::jsonb
                              WHEN i IN (99,201) THEN '[1,2]'::jsonb
                              ELSE to_jsonb(i) END ORDER BY i)
          INTO expected FROM generate_series(1,n) i;
        ASSERT reply = expected, jsonb_build_array(n,reply,expected)::text;
    END LOOP;
    -- A comma in SQL is not an argument boundary. Keep inner arrays and SQL NULL intact.
    EXECUTE 'SELECT ' || a_conf_json_projection(array_fill('NULL'::text,ARRAY[99]) ||
        ARRAY['jsonb_build_array(10,20)','NULL','coalesce(NULL, 30)']) INTO reply;
    ASSERT jsonb_array_length(reply)=102 AND reply->99='[10,20]'::jsonb
        AND reply->100='null'::jsonb AND reply->101='30'::jsonb,reply::text;
    EXECUTE 'SELECT ' || a_conf_json_projection('{}') INTO reply;
    ASSERT reply='[]'::jsonb;
    -- Exercise wide objects independently of the representation index key limit.
    EXECUTE 'SELECT ' || a_conf_json_projection(ARRAY(
        SELECT expr FROM generate_series(1,101) i CROSS JOIN LATERAL
            (VALUES (1,quote_literal(i::text)), (2,(i * 17)::text)) p(pos,expr) ORDER BY i,pos
    ),true) INTO reply;
    ASSERT reply = (SELECT jsonb_object_agg(i::text,i * 17) FROM generate_series(1,101) i);
    SELECT id INTO STRICT actor.current_user_ref FROM a_auth_user WHERE email='1@localhost' AND dba;
    actor.real_user_ref := actor.current_user_ref;
    actor.site := a_runtime_site_ref(2::smallint);
    CALL a_set_user_context(actor);
    ASSERT NOT EXISTS (SELECT FROM wide_catalog), 'Use an empty fixture';
    FOR pass IN 0..1 LOOP
        IF pass=1 THEN
            SELECT jsonb_object_agg(i::text, i * 17) INTO doc FROM generate_series(1,201) i;
            res.failed := false;
            CALL a_call_json_save_obj(actor,res,'1396c',doc || '{"-2":"Wide row"}'::jsonb,saved);
            ASSERT NOT res.failed AND saved->>'-1' IS NOT NULL, res.msg::text;
            -- The object reader builds a positional array before converting it to field IDs.
            CALL a_call_conf_get_obj(actor,res,(saved->>'-1')::uuid,reply);
            ASSERT NOT res.failed AND reply->0 = saved->'-1', res.msg::text;
            ASSERT jsonb_array_length(reply) = (SELECT count(*) FROM a_type_field_map WHERE owner_id='1396c');
            CALL a_call_www_get_obj(actor,res,jsonb_build_object('1',saved->'-1'),reply);
            ASSERT NOT res.failed AND reply#>'{1,-1}' = saved->'-1', res.msg::text;
            ASSERT reply#>>'{1,-2}' = 'Wide row' AND (reply->'1') @> doc, 'Wide object field order changed';
        END IF;
        FOREACH n IN ARRAY ARRAY[1,98,99,100,101,201] LOOP
            SELECT jsonb_agg(jsonb_build_array(i) ORDER BY i), jsonb_agg(true),
                   jsonb_agg(CASE WHEN pass=0 THEN 0 ELSE i * 17 END ORDER BY i)
              INTO columns_json,flags,expected FROM generate_series(1,n) i;
            req := jsonb_build_object('1','00000000-0000-0000-0000-0000396cffec','2',columns_json,
                '3','{}'::jsonb,'4','{}'::jsonb,'5','{}'::jsonb);
            reply := pg_temp.wide_query(actor,req,'flat');
            ASSERT jsonb_array_length(reply->'1')=pass,reply::text;
            IF pass=1 THEN
                ASSERT reply#>'{1,0}' IS NOT DISTINCT FROM jsonb_build_array(0,saved->'-1') || expected,reply::text;
                ASSERT reply#>'{2,0,-1}'=saved->'-1' AND reply#>>'{2,0,5}'='85',reply::text;
            END IF;
            reply := pg_temp.wide_query(actor,req || jsonb_build_object('14','[true]'::jsonb || flags),'export');
            ASSERT reply->'14' IS NOT DISTINCT FROM jsonb_build_array(pass,expected),reply::text;
            ASSERT jsonb_array_length(reply->'1')=pass AND
                (pass=0 OR reply#>'{1,0}'=jsonb_build_array(0,saved->'-1') || expected),reply::text;
            req := req || jsonb_build_object('14','[false]'::jsonb || flags);
            reply := pg_temp.wide_query(actor,req,'totals');
            ASSERT reply->'14' IS NOT DISTINCT FROM jsonb_build_array(pass,expected),reply::text;
            req := req || window_req;
            reply := pg_temp.wide_query(actor,req,'window');
            ASSERT reply->'14' IS NOT DISTINCT FROM jsonb_build_array(pass,expected),reply::text;
            ASSERT jsonb_array_length(reply->'1')=pass AND
                (pass=0 OR reply#>'{1,0}'=jsonb_build_array(0,saved->'-1') || expected),reply::text;
            tree := req || '{"7":{"1":1,"2":[],"3":null}}'::jsonb;
            reply := pg_temp.wide_query(actor,tree,'tree');
            ASSERT reply->'14' IS NOT DISTINCT FROM jsonb_build_array(pass,expected),reply::text;
            ASSERT jsonb_array_length(reply#>'{4,3}')=pass AND
                (pass=0 OR reply#>'{4,3,0}'=jsonb_build_array(1,saved->'-1',false,expected)),reply::text;
            grouped := req || '{"7":{"1":2,"2":[[1]],"3":[]}}'::jsonb;
            reply := pg_temp.wide_query(actor,grouped,'group');
            ASSERT reply->'14' IS NOT DISTINCT FROM jsonb_build_array(pass,expected),reply::text;
            ASSERT jsonb_array_length(reply#>'{4,3}')=pass,reply::text;
            IF pass=1 THEN
                head := reply#>'{4,3,0}';
                ASSERT head->>0='2' AND head->3=to_jsonb(array_fill(NULL::integer,ARRAY[n])),head::text;
                reply := pg_temp.wide_query(actor,jsonb_set(grouped,'{7,3}',head->1),'detail');
                ASSERT reply#>'{4,3,0}' IS NOT DISTINCT FROM jsonb_build_array(1,saved->'-1',false,expected),reply::text;
                ASSERT reply->'14' IS NOT DISTINCT FROM jsonb_build_array(1,expected),reply::text;
            END IF;
        END LOOP;
    END LOOP;
END $wide$;
SELECT to_jsonb(wide_answers) FROM wide_answers;
ROLLBACK;
