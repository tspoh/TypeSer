\set ON_ERROR_STOP on
BEGIN;
SET LOCAL search_path=demo_typeser,pg_temp;
SET LOCAL plpgsql.check_asserts=on;
SET LOCAL typeser.environment='dev';
INSERT INTO a_runtime_publication(singleton,pg_version) VALUES(true,1) ON CONFLICT DO NOTHING;

INSERT INTO a_auth_session(id,owner,site_id,token_hash,expire,version)
SELECT a_uuid_v7('0002'),id,2,decode(repeat('b',64),'hex'),clock_timestamp()+interval '5 minutes',version
FROM a_auth_user WHERE email='1@localhost' AND dba;

CREATE TEMP TABLE refusal_events(owner uuid);
\ir write-refusal-fixture.sql
CREATE FUNCTION pg_temp.try_save(label text) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE payload jsonb; answer jsonb;
BEGIN
    SELECT jsonb_build_object('1','00000000-0000-0000-0000-00000000'||right(id,4),
        '2',jsonb_build_object('-2',label,'-3',label),'3','[]'::jsonb,'4',gen_random_uuid())
        INTO STRICT payload FROM a_type_map WHERE type_name='demo_warehouse' AND t_typ='t';
    CALL a_call_runtime('www',2::smallint,15350,'http://localhost:15351',repeat('b',64),'','','save_obj',payload::text,'',
        answer,true,false,NULL);
    RETURN answer;
END $$;
DO $test$
DECLARE reply jsonb;
BEGIN
    reply:=pg_temp.try_save('Temporary');
    ASSERT reply->>'ok'='0' AND NOT reply?'1' AND reply->>'msg' LIKE '%Write refused by OnWrite%',reply::text;
    ASSERT NOT EXISTS (TABLE refusal_events);
    ASSERT NOT EXISTS (SELECT FROM demo_warehouse WHERE description$='Temporary');
    reply:=pg_temp.try_save('RealTop');
    ASSERT reply->>'ok'='1' AND EXISTS (SELECT FROM demo_warehouse WHERE ref$=(reply->'1'->>'-1')::uuid),reply::text;
END $test$;
ROLLBACK;
