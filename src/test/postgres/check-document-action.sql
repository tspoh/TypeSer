-- Run with psql -X -v test_schema=wx_probe after installing the two recorder/document fixtures.
\set ON_ERROR_STOP 1
SET search_path = :"test_schema", pg_temp;
SET plpgsql.check_asserts = on;
SET client_min_messages = notice;
DO $check$
BEGIN
    IF current_database()<>'register_auxiliary_verification' OR current_schema()<> 'wx_probe'
       OR NOT EXISTS(SELECT FROM a_auth_user WHERE dba AND email='1@localhost') THEN
        RAISE EXCEPTION 'Isolated invoice fixture required';
    END IF;
    ASSERT (SELECT before_write::text[] FROM a_type_map WHERE type_name='wp_invoice') =
        ARRAY['event_wp_prepare','event_wp_probe_mark','event_wp_probe_guard'];
END $check$;

-- Sequences count actual calls even when the writer rolls back its subtransaction.
CREATE TEMP SEQUENCE probe_u;
CREATE TEMP SEQUENCE probe_w;
CREATE TEMP SEQUENCE probe_p;
CREATE FUNCTION pg_temp.invoice_state(id uuid) RETURNS jsonb LANGUAGE sql AS $$
    SELECT jsonb_build_array(
        (SELECT to_jsonb(d) FROM wp_invoice d WHERE ref$=id),
        (SELECT jsonb_agg(m) FROM wp_due m WHERE recorder$=id),
        (SELECT jsonb_agg(m) FROM wp_reserved m WHERE recorder$=id),
        (SELECT jsonb_agg(m) FROM wp_links m WHERE recorder$=id),
        (SELECT jsonb_agg(t ORDER BY to_jsonb(t)) FROM wp_due$balance t),
        (SELECT jsonb_agg(t ORDER BY to_jsonb(t)) FROM wp_reserved$balance t),
        (SELECT jsonb_agg(q ORDER BY to_jsonb(q)) FROM a_exchange_work q),
        (SELECT jsonb_agg(q ORDER BY to_jsonb(q)) FROM a_exchange_departure q))
$$;
CREATE FUNCTION pg_temp.check_action(probe text, mark boolean, command text, expected text,
    loading boolean DEFAULT false, rejection text DEFAULT NULL) RETURNS void LANGUAGE plpgsql AS $$
DECLARE ctx a_ctx; res a_result:=(false,'{}',false)::a_result;
    d wp_invoice; saved wp_invoice; initial jsonb; id uuid; units integer; calls bigint[];
BEGIN
    SELECT u.id,u.id INTO STRICT ctx.current_user_ref,ctx.real_user_ref FROM a_auth_user u WHERE u.dba AND email='1@localhost';
    ctx.site:=a_runtime_site_ref(2::smallint);
    CALL a_set_user_context(ctx);
    d.code$:=74201; d.version$:=0; d.posted$:=false; d.is_deleted$:=false;
    d.date$:='2025-03-15 18:23:21.123'; d.item$:='probe'; d.quantity$:=7; d.reserve$:=true;
    CALL a_call_save_obj(ctx,res,d,in_document_write_mode=>'post');
    ASSERT NOT res.failed AND d.version$=0 AND d.posted$ AND NOT d.is_deleted$, res.msg::text;
    id:=d.ref$;
    ASSERT (SELECT sum(quantity$) FROM wp_due WHERE recorder$=id)=7;
    initial:=pg_temp.invoice_state(id);
    PERFORM setval('pg_temp.probe_u',1),setval('pg_temp.probe_w',1),setval('pg_temp.probe_p',1);
    PERFORM set_config('r1.unfwx_probe',probe,true),set_config('r1.expect_mode',expected,true);
    d.is_deleted$:=mark;
    IF loading THEN d.posted$:=false; d.item$:='loaded'; END IF;
    RAISE NOTICE 'case % mark=% command=% load=%',probe,mark,command,loading;
    CALL a_call_save_obj(ctx,res,d,in_load_mode=>loading,in_document_write_mode=>command);
    SELECT * INTO STRICT saved FROM wp_invoice WHERE ref$=id;
    SELECT coalesce(sum(quantity$),0) INTO units FROM wp_due WHERE recorder$=id;
    calls:=ARRAY[currval('pg_temp.probe_u')-1,currval('pg_temp.probe_w')-1,currval('pg_temp.probe_p')-1];
    RAISE NOTICE 'failed=% version=% deleted=% posted=% due=% U/W/P=%',res.failed,saved.version$,saved.is_deleted$,saved.posted$,units,calls;
    IF rejection IS NOT NULL THEN
        ASSERT res.failed,'Expected refusal: ' || rejection;
        ASSERT position(rejection in res.msg::text)>0,res.msg::text;
        ASSERT calls=ARRAY[0,0,0]::bigint[] AND initial=pg_temp.invoice_state(id),'Refusal changed invoice, sets, totals or queue';
    ELSE
        ASSERT NOT res.failed,res.msg::text;
        ASSERT saved.version$=1 AND saved.posted$=(expected<>'undo' AND NOT loading);
        ASSERT saved.is_deleted$=(probe IN ('allow','load_mark'));
        ASSERT calls=ARRAY[(expected='undo')::integer,1,(expected='post')::integer]::bigint[];
        ASSERT units=CASE WHEN expected='undo' THEN 0 ELSE 7 END;
        ASSERT (SELECT coalesce(sum(quantity$),0) FROM wp_reserved WHERE recorder$=id)=units;
        ASSERT (SELECT count(*) FROM wp_links WHERE recorder$=id AND item$=saved.item$)=1;
    END IF;
END $$;

BEGIN;
SELECT pg_temp.check_action('mark',true,'save','undo',false,'Test guard requires explicit permission for undo');
ROLLBACK;
BEGIN;
SELECT pg_temp.check_action('mark',false,'save','undo',false,'Test guard requires explicit permission for undo');
ROLLBACK;
BEGIN;
SELECT pg_temp.check_action('allow',false,'save','undo');
ROLLBACK;
BEGIN;
SELECT pg_temp.check_action('toggle',false,'save','save');
ROLLBACK;
BEGIN;
SELECT pg_temp.check_action('unmark',true,'save','save');
ROLLBACK;
BEGIN;
SELECT pg_temp.check_action('mark',false,'post','post',false,'marked for deletion');
ROLLBACK;
BEGIN;
SELECT pg_temp.check_action('unchanged',false,'undo','undo');
ROLLBACK;
BEGIN;
SELECT pg_temp.check_action('mark',false,NULL,'undo',false,'Test guard requires explicit permission for undo');
ROLLBACK;
BEGIN;
SELECT pg_temp.check_action('load_mark',false,'save','save',true);
ROLLBACK;
BEGIN;
SELECT pg_temp.check_action('too_late',false,'save','save',false,'final BeforeWrite');
ROLLBACK;
-- A guard followed by another subscriber cannot certify the final action.
BEGIN;
UPDATE a_type_map SET before_write[2]='event_wp_probe_guard', before_write[3]='event_wp_probe_mark'
WHERE type_name='wp_invoice';
SELECT pg_temp.check_action('mark',false,'save','save',false,'Expected final permission check');
ROLLBACK;
BEGIN;
DO $ordinary$
DECLARE ctx a_ctx; res a_result:=(false,'{}',false)::a_result; d wp_ordinary;
BEGIN
    SELECT id,id INTO STRICT ctx.current_user_ref,ctx.real_user_ref FROM a_auth_user WHERE dba AND email='1@localhost';
    ctx.site:=a_runtime_site_ref(2::smallint);
    CALL a_set_user_context(ctx);
    d.code$:=74202; d.date$:='2025-03-15 18:23:21.123'; d.version$:=0; d.quantity$:=7;
    d.posted$:=false; d.is_deleted$:=false; d.item$:='ordinary'; d.reserve$:=false;
    CALL a_call_save_obj(ctx,res,d,in_document_write_mode=>'post');
    ASSERT NOT res.failed AND d.posted$;
    PERFORM set_config('r1.unfwx_probe','allow',true);
    CALL a_call_save_obj(ctx,res,d,'{"expect_mode":"undo"}',false,'save');
    ASSERT NOT res.failed AND d.version$=1 AND d.is_deleted$ AND NOT d.posted$,res.msg::text;
END $ordinary$;
ROLLBACK;
\echo PASS document action and late changes
