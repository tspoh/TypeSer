-- Opt in on disposable fixtures only. Each repetition commits one write.
-- Warehouse: runDemoPostgresSuite with only this SQL, nodeSuites: [].
-- Accounting: check-accounting-exchange.mjs --bench-sets using its guarded test cluster.
\set ON_ERROR_STOP on
SET plpgsql.check_asserts = on;
SET typeser.environment = 'dev';
SET client_min_messages = warning;
CREATE TEMP TABLE bench_cases(scenario text, width integer, reg text, a jsonb, b jsonb);
CREATE TEMP TABLE bench_results(scenario text, width integer, call_ms numeric, tx_ms numeric, relations integer, allocated bigint);
DO $prepare$
DECLARE
    wh uuid; dept uuid; doc uuid; row_data jsonb; batch jsonb; n integer; k text; amount_id text;
BEGIN
    ASSERT current_setting('fsync')='on' AND current_setting('synchronous_commit')='on';
    IF current_schema()='demo_typeser' THEN
        ASSERT current_database()='typeser_post208_verification';
        SELECT ref$ INTO STRICT wh FROM demo_warehouse WHERE predefined_name$='north$';
    ELSE
        ASSERT current_database() LIKE 'ax\_%' AND current_setting('cluster_name') LIKE 'ax\_ts\_%'
            AND shobj_description((SELECT oid FROM pg_database WHERE datname=current_database()),'pg_database') LIKE 'accounting/%';
        SELECT ref$ INTO STRICT doc FROM t_doc WHERE code$='DOC-1';
        SELECT ref$ INTO STRICT dept FROM t_dept WHERE code$='D';
        SELECT to_jsonb(m) INTO STRICT row_data FROM t_reg m WHERE recorder$=doc AND rn$=1;
        UPDATE a_type_map SET before_write='{}', on_write='{}' WHERE type_name='t_reg';
        ASSERT EXISTS(SELECT FROM a_exchange_plan_content WHERE target_type_id=pg_temp.tid('t_reg'));
        ASSERT NOT EXISTS(SELECT FROM a_exchange_plan_content WHERE target_type_id=pg_temp.tid('t_sales'));
    END IF;
    FOREACH n IN ARRAY ARRAY[0,1,10,100,1000] LOOP
        IF wh IS NOT NULL THEN
            SELECT coalesce(jsonb_agg(jsonb_build_object('-13',to_char(date '2029-01-01'+i,'YYYY-MM-DD')||'T00:00:00Z',
                '1',wh,'2',10) ORDER BY i),'[]') INTO batch FROM generate_series(1,n) AS i;
            INSERT INTO bench_cases VALUES ('independent',n,'demo_feat_tariff',batch,
                CASE WHEN n=0 THEN batch ELSE jsonb_set(batch,'{0,2}','11') END);
            IF n=1 THEN INSERT INTO bench_cases VALUES ('editor',n,'demo_feat_tariff',batch->0,(batch->0)||'{"2":11}'); END IF;
        ELSE
            FOREACH k IN ARRAY ARRAY['t_sales','t_reg'] LOOP
                EXECUTE format('SELECT a_recorder_array_json(ARRAY(SELECT jsonb_populate_record(NULL::%I,
                    $1||jsonb_build_object(''rn$'',i)) FROM generate_series(1,$2) i),$3,''replace'',false,NULL)',k)
                    INTO batch USING CASE WHEN k='t_reg' THEN row_data ELSE jsonb_build_object(
                        'recorder$',doc,'dept$',dept,'period$','2025-02-01','active$',true,'amount$',10) END,n,pg_temp.tid(k);
                SELECT field_id INTO STRICT amount_id FROM a_type_field_map WHERE owner_name=k
                    AND field_name='amount$';
                INSERT INTO bench_cases SELECT scenario,n,reg,batch,CASE WHEN n=0 THEN batch
                    ELSE jsonb_set(batch,ARRAY['0',amount_id],'11') END
                FROM (VALUES ('subscribed','t_sales'), ('direct','t_sales'), ('exchange-ledger','t_reg')) c(scenario,reg)
                WHERE reg=k;
            END LOOP;
            INSERT INTO bench_cases VALUES ('posting',n,'t_sales',NULL,NULL);
        END IF;
    END LOOP;
END $prepare$;

DO $bench$
DECLARE
    c record; ctx a_ctx; res a_result; reply jsonb; tid text; payload jsonb; doc uuid; i integer;
    t0 timestamptz; t1 timestamptz; t2 timestamptz; t3 timestamptz; relations int; allocated bigint;
    xid xid8; outcome text; passes int; warm int; key_data jsonb; actual int;
BEGIN
    IF current_schema()='demo_typeser' THEN
        SELECT id INTO STRICT ctx.current_user_ref FROM a_auth_user WHERE dba AND email='1@localhost';
        ctx.real_user_ref:=ctx.current_user_ref; ctx.site:=a_runtime_site_ref(2::smallint);
    ELSE
        ctx:=pg_temp.lab_ctx();
        SELECT ref$ INTO STRICT doc FROM t_doc WHERE code$='DOC-1';
    END IF;
    ctx.is_debug:=false;
    FOR c IN SELECT * FROM bench_cases ORDER BY scenario='direct',scenario,width LOOP
        SELECT id INTO STRICT tid FROM a_type_map WHERE type_name=c.reg AND t_typ='t';
        IF c.scenario='direct' THEN UPDATE a_type_map SET before_write='{}', on_write='{}' WHERE id=tid; END IF;
        IF c.scenario='posting' THEN PERFORM set_config('r1.test_matrix','bench'||c.width,false); END IF;
        IF c.scenario='editor' THEN
            CALL a_set_user_context(ctx);
            res.failed:=false;
            key_data:=c.a-'2';
            CALL a_call_json_info_register(ctx,res,tid,'write',jsonb_build_array(c.a),'{}',reply);
            ASSERT NOT res.failed,res.msg::text;
            CALL a_call_json_info_register_editor(ctx,res,tid,'load',key_data,NULL,NULL,reply);
            ASSERT NOT res.failed AND reply->'expected' IS NOT NULL,res.msg::text;
        END IF;
        COMMIT;
        passes:=CASE WHEN c.width=1000 THEN 6 WHEN c.width=100 THEN 12 ELSE 40 END;
        warm:=CASE WHEN c.width>=100 THEN 2 ELSE 5 END;
        FOR i IN 1..passes+warm LOOP
            t0:=clock_timestamp();
            CALL a_set_user_context(ctx);
            ASSERT pg_current_xact_id() IS DISTINCT FROM xid;
            xid:=pg_current_xact_id();
            payload:=CASE WHEN i%2=0 THEN c.a ELSE c.b END;
            res:=NULL; res.failed:=false;
            relations:=pg_stat_get_xact_tuples_inserted('pg_class'::regclass);
            t1:=clock_timestamp();
            IF c.scenario='posting' THEN
                outcome:=pg_temp.expense('BENCH',10+i%2);
                ASSERT outcome='ok',outcome;
            ELSIF c.scenario='independent' THEN
                CALL a_call_json_info_register(ctx,res,tid,'write',payload,'{}',reply);
            ELSIF c.scenario='editor' THEN
                CALL a_call_json_info_register_editor(ctx,res,tid,'update',key_data,reply->'expected',payload,reply);
            ELSE
                CALL a_call_json_register_set(ctx,res,tid,'replace',doc,payload,reply);
            END IF;
            t2:=clock_timestamp();
            ASSERT NOT res.failed,res.msg::text;
            relations:=pg_stat_get_xact_tuples_inserted('pg_class'::regclass)-relations;
            IF i=warm THEN SELECT sum(total_bytes) INTO allocated FROM pg_backend_memory_contexts; END IF;
            COMMIT;
            t3:=clock_timestamp();
            IF i>warm THEN
                INSERT INTO bench_results VALUES(c.scenario,c.width,1000*extract(epoch FROM t2-t1),1000*extract(epoch FROM t3-t0),relations,allocated);
                COMMIT;
            END IF;
        END LOOP;
        IF c.scenario='posting' THEN
            SELECT count(*) INTO actual FROM t_sales s JOIN t_doc d ON d.ref$=s.recorder$ WHERE d.code$='BENCH';
            ASSERT actual=c.width;
        ELSIF c.scenario='editor' THEN ASSERT reply->'expected' IS NOT NULL;
        ELSIF c.scenario<>'independent' OR c.width>0 THEN ASSERT jsonb_array_length(reply)=c.width;
        END IF;
    END LOOP;
END $bench$;
SELECT 'PASS register-write',scenario,width,count(*) AS commits,
    round(percentile_cont(.5) WITHIN GROUP (ORDER BY call_ms)::numeric,3) AS call_p50,
    round(percentile_cont(.95) WITHIN GROUP (ORDER BY call_ms)::numeric,3) AS call_p95,
    round(percentile_cont(.5) WITHIN GROUP (ORDER BY tx_ms)::numeric,3) AS tx_p50,
    round(percentile_cont(.95) WITHIN GROUP (ORDER BY tx_ms)::numeric,3) AS tx_p95,
    max(relations) AS catalog_inserts, max(allocated)/1024 AS warm_backend_kib
FROM bench_results GROUP BY scenario,width ORDER BY scenario,width;
