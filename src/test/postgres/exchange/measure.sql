-- Synthetic PG18 distribution. No platform records from other schemas. All
-- inserts, the selection and the measured acknowledgement are rolled back.
BEGIN;
CREATE TEMP TABLE observed (operation text PRIMARY KEY, plan jsonb);
CREATE TEMP TABLE readers AS
    SELECT i,CASE WHEN i=1 THEN c.peer ELSE a_uuid_v7(right(c.plan_type_id,4)) END AS target,
        CASE WHEN i=1 THEN c.channel_id ELSE gen_random_uuid() END AS cycle,c.plan_type_id
    FROM a_exchange_channel c CROSS JOIN generate_series(1,256) i WHERE c.stage='active';
CREATE TEMP TABLE batch AS
    WITH inserted AS (
        INSERT INTO a_exchange_key(target_type_id,val,generation)
        SELECT id,jsonb_build_object('-1',a_uuid_v7(right(id,4))),1
        FROM a_exchange_type CROSS JOIN generate_series(1,768) WHERE name='test_partner'
        RETURNING key_id,(val->>'-1')::uuid AS ref
    )
    SELECT *,row_number() OVER (ORDER BY key_id) AS i FROM inserted;

INSERT INTO test_partner$chngr
    (plan_type_id$,node_ref$,message_no$,change_id$,channel_id$,key_id$,ref$)
SELECT r.plan_type_id,r.target,CASE WHEN mod(b.i,4)<>0 THEN (b.i-1)/4+1 END,
    gen_random_uuid(),r.cycle,b.key_id,b.ref
FROM batch b CROSS JOIN readers r ORDER BY b.i,r.i;
ANALYZE test_partner$chngr;
ANALYZE a_exchange_key;
DO $measurement$
DECLARE
    report jsonb; cmd text; effective text;
    pair readers%ROWTYPE;
    all_ids bigint[]; fresh bigint[]; covered bigint[]; sample bigint[]; found_ids bigint[];
    operation record;
BEGIN
    SELECT * INTO STRICT pair FROM readers WHERE i=1;
    IF (SELECT count(*) FROM test_partner$chngr)<>196608 THEN RAISE EXCEPTION 'Not an empty test queue'; END IF;
    SELECT array_agg(key_id ORDER BY i),array_agg(key_id ORDER BY i) FILTER (WHERE i%4=0),
           array_agg(key_id ORDER BY i) FILTER (WHERE i<=192 AND i%4<>0)
      INTO all_ids,fresh,covered FROM batch;
    sample:=all_ids[1:2];
    -- Use the installed statements, including the correct overload and
    -- the exact arrays used to recheck membership after locking.
    FOR operation IN SELECT * FROM (VALUES
        ('candidates','a_exchange_select_keys','SELECT array_agg(key_id$) FROM %I.%I'),
        ('filter','a_exchange_select_keys','SELECT array_agg(key_id$) FROM %I.%I'),
        ('incoming','a_exchange_lock_incoming','SELECT array_agg(key_id$) FROM %I.%I'),
        ('select','a_exchange_collect_changes','INSERT INTO a_exchange_selection(key_id,'),
        ('stamp','a_exchange_collect_changes','UPDATE %I.%I q SET message_no$=$4'),
        ('numbered','a_exchange_numbered','SELECT array_agg(key_id$) FROM %I.%I'),
        ('ack','a_exchange_remove_number','DELETE FROM %I.%I WHERE plan_type_id$=$1')) AS q(stage,routine,marker)
    LOOP
        SELECT prosrc INTO STRICT effective FROM pg_proc
            WHERE pronamespace=current_schema()::regnamespace AND proname=operation.routine
              AND strpos(prosrc,operation.marker)>0;
        cmd:=format(split_part(substr(effective,strpos(effective,operation.marker)),'''',1),
            current_schema(),'test_partner$chngr');
        effective:='EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) '||cmd;
        IF operation.stage IN ('candidates','filter') THEN
            EXECUTE effective INTO report USING pair.plan_type_id,pair.target,pair.cycle,operation.stage='candidates',sample;
            EXECUTE cmd INTO found_ids USING pair.plan_type_id,pair.target,pair.cycle,operation.stage='candidates',sample;
            IF cardinality(found_ids) IS DISTINCT FROM (CASE WHEN operation.stage='candidates' THEN 768 ELSE 2 END)
                THEN RAISE EXCEPTION 'Candidate count'; END IF;
        ELSIF operation.stage='incoming' THEN
            EXECUTE effective INTO report USING pair.plan_type_id,pair.target,sample;
            EXECUTE cmd INTO found_ids USING pair.plan_type_id,pair.target,sample;
            IF cardinality(found_ids) IS DISTINCT FROM 2 THEN RAISE EXCEPTION 'Incoming count'; END IF;
        ELSIF operation.stage='select' THEN
            EXECUTE effective INTO report USING pair.plan_type_id,pair.target,pair.cycle,1::smallint,all_ids,1;
            IF (SELECT count(*) FROM a_exchange_selection)<>768 THEN RAISE EXCEPTION 'Selection count'; END IF;
            EXECUTE 'EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)
                SELECT ref$ FROM test_partner$chngr WHERE plan_type_id$=$1 AND node_ref$=$2 AND message_no$<=48'
                INTO effective USING pair.plan_type_id,pair.target;
            INSERT INTO observed VALUES ('cover',effective::jsonb);
            EXECUTE 'EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)
                SELECT change_id$ FROM test_partner$chngr WHERE ref$=$1 AND plan_type_id$=$2 AND node_ref$=$3'
                INTO effective USING (SELECT ref FROM batch WHERE i=1),pair.plan_type_id,pair.target;
            INSERT INTO observed VALUES ('identity',effective::jsonb);
            -- An additional lookup for two independent registrations.
            EXECUTE 'EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)
                SELECT change_id$ FROM test_partner$chngr WHERE plan_type_id$=$1 AND
                  ((ref$=$2 AND node_ref$=$3) OR (ref$=$4 AND node_ref$=$5))'
                INTO effective USING pair.plan_type_id,(SELECT ref FROM batch WHERE i=1),pair.target,
                    (SELECT ref FROM batch WHERE i=2),(SELECT target FROM readers WHERE i=2);
            INSERT INTO observed VALUES ('twoKeys',effective::jsonb);
        ELSIF operation.stage='stamp' THEN
            EXECUTE effective INTO report USING pair.plan_type_id,pair.target,pair.cycle,193::bigint,
                pg_current_xact_id(),fresh,1;
            IF (SELECT count(*) FROM test_partner$chngr WHERE message_no$=193)<>192
                THEN RAISE EXCEPTION 'First numbering'; END IF;
        ELSIF operation.stage='numbered' THEN
            EXECUTE effective INTO report USING pair.plan_type_id,pair.target,pair.cycle,48::bigint;
            EXECUTE cmd INTO found_ids USING pair.plan_type_id,pair.target,pair.cycle,48::bigint;
            IF cardinality(found_ids) IS DISTINCT FROM 144 OR NOT found_ids @> covered
                THEN RAISE EXCEPTION 'Covered numbers'; END IF;
        ELSE
            EXECUTE effective INTO report USING pair.plan_type_id,pair.target,pair.cycle,48::bigint,covered;
            IF (SELECT count(*) FROM test_partner$chngr)<>196464 THEN RAISE EXCEPTION 'ACK count'; END IF;
        END IF;
        INSERT INTO observed VALUES(operation.stage,report);
    END LOOP;
END $measurement$;
SELECT jsonb_object_agg(operation,plan->0) FROM observed;
ROLLBACK;
