-- Opt-in only. Invoke from a fresh runDemoPostgresSuite with this file as
-- the sole sqlSuite and nodeSuites: []. Every iteration commits real data.
\set ON_ERROR_STOP on
SET search_path = demo_typeser, pg_temp;
SET typeser.environment = 'dev';
SET client_min_messages = warning;
SET plpgsql.check_asserts = on;
CREATE TEMP TABLE single_save_results(id integer PRIMARY KEY, writer_ms numeric, transaction_ms numeric);
DO $benchmark$
DECLARE
    ctx a_ctx;
    r a_result;
    pay demo_payment;
    original bigint;
    start_time timestamptz;
    call_time timestamptz;
    written timestamptz;
    finished timestamptz;
    writers numeric[] := '{}';
    durations numeric[] := '{}';
    n integer;
    previous_xid xid8;
BEGIN
    ASSERT current_database()='typeser_post208_verification' AND current_schema()='demo_typeser';
    ASSERT current_setting('fsync')='on' AND current_setting('synchronous_commit')='on';
    ASSERT (SELECT cardinality(before_write)=1 AND cardinality(on_write)=1 FROM a_type_map WHERE type_name='demo_payment');
    SELECT id INTO STRICT ctx.current_user_ref FROM a_auth_user WHERE email='1@localhost' AND dba;
    ctx.real_user_ref:=ctx.current_user_ref;
    ctx.site:=a_runtime_site_ref(2::smallint);
    ctx.is_debug:=false;
    CALL a_set_user_context(ctx);
    SELECT * INTO STRICT pay FROM demo_payment WHERE code$='PAY000001';
    pay.ref$:=NULL;
    pay.version$:=0;
    pay.posted$:=false;
    pay.code$:='PAY900000';
    r.failed:=false;
    CALL a_call_save_obj(ctx,r,pay);
    ASSERT NOT r.failed AND pay.ref$ IS NOT NULL AND NOT pay.posted$,r.msg::text;
    original:=pay.version$;
    COMMIT;
    FOR n IN 1..1050 LOOP
        start_time:=clock_timestamp();
        CALL a_set_user_context(ctx);
        ASSERT pg_current_xact_id() IS DISTINCT FROM previous_xid;
        previous_xid:=pg_current_xact_id();
        r:=NULL;
        r.failed:=false;
        pay.comment$:='Save '||lpad(n::text,4,'0');
        call_time:=clock_timestamp();
        CALL a_call_save_obj(ctx,r,pay);
        written:=clock_timestamp();
        ASSERT NOT r.failed AND pay.version$=original+n AND pay.comment$='Save '||lpad(n::text,4,'0'),r.msg::text;
        COMMIT;
        finished:=clock_timestamp();
        IF n>50 THEN
            writers:=array_append(writers,1000*extract(epoch FROM written-call_time));
            durations:=array_append(durations,1000*extract(epoch FROM finished-start_time));
        END IF;
    END LOOP;
    ASSERT (SELECT version$=original+1050 AND comment$='Save 1050' AND NOT posted$ FROM demo_payment WHERE ref$=pay.ref$);
    INSERT INTO single_save_results SELECT i,w,t FROM unnest(writers,durations) WITH ORDINALITY AS s(w,t,i);
END $benchmark$;
SELECT 'PASS single demo_payment update' AS benchmark, coalesce(((id-1)/200)::text,'all') AS block, count(*) AS commits,
       round(avg(writer_ms),3) AS save_avg,round(percentile_cont(.5) WITHIN GROUP (ORDER BY writer_ms)::numeric,3) AS save_p50,
       round(percentile_cont(.95) WITHIN GROUP (ORDER BY writer_ms)::numeric,3) AS save_p95,
       round(avg(transaction_ms),3) AS tx_avg,round(percentile_cont(.5) WITHIN GROUP (ORDER BY transaction_ms)::numeric,3) AS tx_p50,
       round(percentile_cont(.95) WITHIN GROUP (ORDER BY transaction_ms)::numeric,3) AS tx_p95
FROM single_save_results GROUP BY ROLLUP ((id-1)/200) ORDER BY block;
