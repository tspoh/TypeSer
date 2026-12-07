-- Exercise trusted PL/pgSQL and the browser admission boundary on the published RRW example.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL plpgsql.check_asserts=on;
\if :{?test_schema}
SET LOCAL search_path=:"test_schema",pg_temp;
\else
SET LOCAL search_path=dev_p1,pg_temp;
\endif
CREATE FUNCTION pg_temp.id(rel text) RETURNS text LANGUAGE sql STABLE AS $$ SELECT id FROM a_type_map WHERE type_name=rel AND t_typ='t' $$;
CREATE FUNCTION pg_temp.data(rel text,mode text,values_ jsonb, expected text DEFAULT NULL,ms integer DEFAULT NULL) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE r a_result; ctx a_ctx; previous text:=current_setting('lock_timeout');
BEGIN
    CALL a_call_data_lock(ctx,r,jsonb_build_array(jsonb_build_object('type_id',pg_temp.id(rel),'mode',mode,'values',values_)),ms);
    ASSERT current_setting('lock_timeout')=previous;
    IF expected IS NULL THEN ASSERT NOT coalesce(r.failed,false),r.msg::text;
    ELSE ASSERT r.failed AND r.msg::text ILIKE '%'||expected||'%',r.msg::text; END IF;
END $$;
DO $data$
DECLARE r a_result; ctx a_ctx; stock rrw_stock; doc uuid:=a_uuid_v7(right(pg_temp.id('rrw_document'),4));
BEGIN
    PERFORM pg_temp.data('rrw_stock','shared','{"1":"DLK"}',NULL,135);
    PERFORM pg_temp.data('rrw_stock','exclusive','{"1":"DLK"}');
    PERFORM pg_temp.data('rrw_stock','shared','{"-13":"2026-12-05"}');
    PERFORM pg_temp.data('rrw_stock','exclusive','{"1":{"from":"A","to":"D"}}');
    PERFORM pg_temp.data('rrw_stock','exclusive','{}');
    PERFORM pg_temp.data('rrw_document','shared',jsonb_build_object('-1',doc));
    PERFORM pg_temp.data('rrw_document','exclusive','{"-1":"wrong"}','uuid');
    PERFORM pg_temp.data('rrw_document','exclusive','{"-3":123}','outside');
    PERFORM pg_temp.data('rrw_stock','shared','{"2":10}','outside');
    PERFORM pg_temp.data('rrw_stock','shared',jsonb_build_object('-14',doc),'outside');
    PERFORM pg_temp.data('rrw_stock','shared','{"-13":{"from":"bad","to":"2026-12-05"}}','timestamp');
    PERFORM pg_temp.data('rrw_stock','unknown','{}','specification');
    PERFORM pg_temp.data('rrw_stock','exclusive','{}','timeout',0);
    stock.warehouse$:='typed';
    CALL a_call_lock_register_dimensions(ctx,r,'exclusive',ARRAY[stock],200);
    ASSERT NOT coalesce(r.failed,false),r.msg::text;
    ASSERT NOT has_function_privilege('r1_runtime','a_call_data_lock(a_ctx,a_result,jsonb,integer)','EXECUTE');
    ASSERT NOT has_table_privilege('r1_runtime','a_edit_lock','SELECT');
END $data$;
DO $writers$
DECLARE writer regprocedure;
BEGIN
    FOREACH writer IN ARRAY ARRAY[
        'a_call_json_info_register(a_ctx,a_result,text,text,jsonb,jsonb,jsonb,jsonb,boolean)'::regprocedure,
        'a_call_save_info_register(a_ctx,a_result,anyarray,jsonb,boolean)'::regprocedure,
        'a_call_json_register_set(a_ctx,a_result,text,text,uuid,jsonb,jsonb,jsonb,boolean)'::regprocedure,
        'a_call_save_register_set(a_ctx,a_result,uuid,anyarray,text,jsonb,boolean)'::regprocedure
    ] LOOP
        ASSERT NOT has_function_privilege('r1_runtime',writer,'EXECUTE'),writer::text;
        ASSERT NOT has_function_privilege('public',writer,'EXECUTE'),writer::text;
        ASSERT has_function_privilege(current_user,writer,'EXECUTE'),writer::text;
    END LOOP;
END $writers$;
CREATE TEMP TABLE edit_fixture(one a_ctx,two a_ctx,doc uuid,ver bigint,reg_key jsonb);
DO $seed$
DECLARE a a_ctx; b a_ctx; d rrw_document; r a_result; reg rrw_independent; regs rrw_independent[]; key jsonb;
BEGIN
    SELECT id INTO STRICT a.current_user_ref FROM a_auth_user WHERE dba AND email='1@localhost';
    a.site:=a_runtime_site_ref(1::smallint); a.real_user_ref:=a.current_user_ref;
    CALL a_set_user_context(a);
    a.session_id:=a_uuid_v7('0002'); b:=a; b.session_id:=a_uuid_v7('0002');
    INSERT INTO a_auth_session(id,owner,site_id,token_hash,expire,version)
        SELECT id,a.real_user_ref,1,sha256(uuid_send(id)),clock_timestamp()+interval '1 hour',0 FROM unnest(ARRAY[a.session_id,b.session_id]) id;
    r.failed:=false;
    d.code$:=713021; d.date$:='2051-01-01'; d.is_deleted$:=false;
    CALL a_call_save_obj(a,r,d); ASSERT NOT coalesce(r.failed,false),r.msg::text;
    reg.warehouse$:='DLK-edit'; reg.quantity$:=42; regs:=ARRAY[reg];
    CALL a_call_save_info_register(a,r,regs); ASSERT NOT coalesce(r.failed,false),r.msg::text;
    key:=jsonb_build_object('1',reg.warehouse$);
    INSERT INTO edit_fixture VALUES(a,b,d.ref$,d.version$,key);
END $seed$;
CREATE FUNCTION pg_temp.edit(a a_ctx,form uuid,op text,more jsonb DEFAULT '{}',expect text DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE r a_result; info jsonb;
BEGIN
    a.proc:='edit_lock'; a.request_mode:='www'; r.failed:=false;
    CALL a_check_operation_policy(a,r);
    CALL a_call_www(a,r,jsonb_build_object('operation',op,'form_id',form)||more,info);
    IF expect IS NULL THEN ASSERT NOT coalesce(r.failed,false),r.msg::text;
    ELSE ASSERT r.failed AND r.msg::text ILIKE '%'||expect||'%',r.msg::text; END IF;
    RETURN info;
END $$;
DO $edit$
DECLARE f edit_fixture; form uuid:=gen_random_uuid(); other uuid:=gen_random_uuid(); target jsonb; reg jsonb;
    first_lock jsonb; info jsonb; stale jsonb; r a_result; d rrw_document; previous timestamptz; offsite a_ctx;
BEGIN
    SELECT * INTO STRICT f FROM edit_fixture;
    target:=jsonb_build_object('key',f.doc,'version',f.ver,'type_id',pg_temp.id('rrw_document'));
    reg:=jsonb_build_object('key',f.reg_key,'type_id',pg_temp.id('rrw_independent'));
    PERFORM pg_temp.edit(f.one,form,'lock',target||jsonb_build_object('version',f.ver+1),'modified or deleted');
    first_lock:=pg_temp.edit(f.one,form,'lock',target); ASSERT (first_lock->>'locked')::boolean;
    info:=pg_temp.edit(f.one,form,'lock',target); ASSERT info->'locked_at'=first_lock->'locked_at';
    info:=pg_temp.edit(f.one,other,'lock',target,'locked for editing'); ASSERT (info->>'same_session')::boolean AND info ? 'owner_name';
    info:=pg_temp.edit(f.two,form,'lock',target,'locked for editing'); ASSERT NOT (info->>'same_session')::boolean;
    PERFORM pg_temp.edit(f.two,form,'unlock'); PERFORM pg_temp.edit(f.one,other,'unlock',target-'version');
    ASSERT (SELECT count(*)=1 FROM a_edit_lock WHERE target_key=f.doc::text);
    PERFORM pg_temp.edit(f.one,form,'lock',reg);
    SELECT expires_at INTO previous FROM a_edit_lock WHERE target_key=f.doc::text;
    PERFORM pg_temp.edit(f.one,form,'renew'); ASSERT (SELECT expires_at>=previous FROM a_edit_lock WHERE target_key=f.doc::text);
    r.failed:=false;
    SELECT * INTO d FROM rrw_document WHERE ref$=f.doc; d.date$:=d.date$+interval '1 second';
    CALL a_call_save_obj(f.two,r,d); ASSERT NOT coalesce(r.failed,false),r.msg::text;
    PERFORM pg_temp.edit(f.one,form,'lock',target,'modified or deleted');
    target:=target||jsonb_build_object('version',d.version$);
    UPDATE a_edit_lock SET expires_at=now()-interval '1 second' WHERE target_key=f.doc::text;
    info:=pg_temp.edit(f.two,other,'lock',target); ASSERT (info->>'locked')::boolean;
    PERFORM pg_temp.edit(f.one,form,'unlock'); ASSERT NOT EXISTS(SELECT FROM a_edit_lock WHERE session_id=(f.one).session_id);
    ASSERT EXISTS(SELECT FROM a_edit_lock WHERE session_id=(f.two).session_id);
    PERFORM pg_temp.edit(f.two,other,'lock',reg);
    DELETE FROM a_auth_session WHERE id=(f.two).session_id;
    ASSERT NOT EXISTS(SELECT FROM a_edit_lock WHERE session_id=(f.two).session_id);
    PERFORM pg_temp.edit(f.two,other,'lock',target,'active application session');
    PERFORM pg_temp.edit(f.one,form,'lock',target||jsonb_build_object('session_id',(f.two).session_id),'Invalid edit lock request');
    PERFORM pg_temp.edit(f.one,form,'data_lock','{}','Invalid edit lock request');
    offsite:=f.one; offsite.site:=a_runtime_site_ref(2::smallint);
    PERFORM pg_temp.edit(offsite,form,'lock',target,'session');
END $edit$;
CREATE POLICY dlk_unreadable ON rrw_document AS RESTRICTIVE FOR SELECT TO r1_runtime USING(false);
DO $$ DECLARE f edit_fixture; BEGIN
    SELECT * INTO f FROM edit_fixture;
    PERFORM pg_temp.edit(f.one,gen_random_uuid(),'lock',jsonb_build_object('type_id',pg_temp.id('rrw_document'),'key',f.doc),'modified or deleted');
END $$;
-- Allow this fixture row to reach the editor's DML and raise both retryable errors there.
CREATE POLICY dlk_retry_row ON rrw_independent FOR UPDATE TO r1_runtime
    USING (warehouse$='DLK-edit') WITH CHECK (warehouse$='DLK-edit');
CREATE FUNCTION pg_temp.retry_write() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'retry register write' USING ERRCODE=current_setting('test.retry_state');
END $$;
CREATE TRIGGER retry_write BEFORE UPDATE ON rrw_independent FOR EACH ROW EXECUTE FUNCTION pg_temp.retry_write();
DO $retry$
DECLARE f edit_fixture; r a_result; loaded jsonb; reply jsonb; state text;
BEGIN
    SELECT * INTO STRICT f FROM edit_fixture;
    CALL a_set_user_context(f.one); r.failed:=false;
    CALL a_call_json_info_register_editor(f.one,r,pg_temp.id('rrw_independent'),'load',f.reg_key,NULL,NULL,loaded);
    ASSERT NOT coalesce(r.failed,false),r.msg::text;
    FOREACH state IN ARRAY ARRAY['40001','40P01'] LOOP
        PERFORM set_config('test.retry_state',state,true);
        BEGIN
            CALL a_call_json_info_register_editor(f.one,r,pg_temp.id('rrw_independent'),'update',f.reg_key,loaded->'expected','{"2":43}',reply);
            RAISE EXCEPTION 'Editor swallowed SQLSTATE %: %',state,r.msg;
        EXCEPTION WHEN serialization_failure OR deadlock_detected THEN
            ASSERT SQLSTATE=state;
        END;
    END LOOP;
END $retry$;
ROLLBACK;
\echo PASS namespace validation, typed and range locks, writer privileges, retryable SQLSTATEs, versions, ownership, expiry, form cleanup, RLS and session cascade
