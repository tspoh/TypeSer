\set ON_ERROR_STOP on
-- This fixture commits its setup and control write. Run last in the disposable suite only.
\getenv disposable TYPESER_DISPOSABLE_PG
\if :disposable
\else
    \quit 1
\endif
SET search_path = demo_typeser, pg_temp;
SET typeser.environment = 'dev';
SET plpgsql.check_asserts = on;
DO $$ BEGIN
    IF current_database() <> 'typeser_post208_verification' THEN RAISE EXCEPTION 'Disposable database required'; END IF;
END $$;

INSERT INTO a_runtime_publication(singleton,pg_version) VALUES(true,1) ON CONFLICT DO NOTHING;
INSERT INTO a_auth_session(id,owner,site_id,token_hash,expire,version)
SELECT a_uuid_v7('0002'),id,2,decode(repeat('b',64),'hex'),clock_timestamp()+interval '5 minutes',version
FROM a_auth_user WHERE email='1@localhost' AND dba;

CREATE TABLE refusal_events(owner uuid);
\ir write-refusal-fixture.sql

SELECT '00000000-0000-0000-0000-00000000'||right(id,4) AS warehouse
FROM a_type_map WHERE type_name='demo_warehouse' AND t_typ='t' \gset
SELECT jsonb_build_object('1', :'warehouse','2',jsonb_build_object('-2','RefusedTop','-3','RefusedTop'),
    '3','[]'::jsonb,'4',gen_random_uuid()) AS payload \gset
CALL a_call_runtime('www',2::smallint,15350,'http://localhost:15351',repeat('b',64),'','','save_obj',
    :'payload','',NULL,false,false,NULL) \gset refusal_
SELECT jsonb_build_object('1', :'warehouse','2',jsonb_build_object('-2','RealTop','-3','RealTop'),
    '3','[]'::jsonb,'4',gen_random_uuid()) AS payload \gset
CALL a_call_runtime('www',2::smallint,15350,'http://localhost:15351',repeat('b',64),'','','save_obj',
    :'payload','',NULL,false,false,NULL) \gset real_
\connect -reuse-previous=on -
SET search_path = demo_typeser, pg_temp;
SET plpgsql.check_asserts = on;
SELECT set_config('test.refusal', :'refusal_res', false), set_config('test.control', :'real_res', false);
DO $$
DECLARE refusal jsonb := current_setting('test.refusal')::jsonb;
        control jsonb := current_setting('test.control')::jsonb;
BEGIN
    ASSERT refusal->>'ok'='0' AND NOT refusal?'1' AND NOT refusal?'code' AND refusal->>'msg' LIKE '%Write refused by OnWrite%',refusal::text;
    ASSERT control->>'ok'='1',control::text;
    ASSERT NOT EXISTS (SELECT FROM demo_warehouse WHERE description$='RefusedTop');
    ASSERT NOT EXISTS (TABLE refusal_events);
    ASSERT EXISTS (SELECT FROM demo_warehouse WHERE description$='RealTop' AND ref$=(control->'1'->>'-1')::uuid);
END $$;
