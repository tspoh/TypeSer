BEGIN;
SET LOCAL typeser.environment='dev';
-- Only this fixture's independent-register editor uses the runtime role.
CREATE POLICY test_measure ON t_measure FOR ALL TO r1_runtime
    USING (a_current_user_ref() IS NOT NULL)
    WITH CHECK (a_current_user_ref() IS NOT NULL AND marker$<>'hidden');

CREATE FUNCTION pg_temp.check_result(r a_result, expected text DEFAULT NULL) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
    IF expected IS NULL AND r.failed OR expected IS NOT NULL AND
        (r.failed IS NOT TRUE OR coalesce(array_to_string(r.msg,' '),'') NOT LIKE '%'||expected||'%') THEN
        RAISE EXCEPTION 'Expected %, got %',coalesce(expected,'success'),r.msg;
    END IF;
END $$;

DO $checks$
DECLARE
    ctx a_ctx;
    ok a_result:=(false,'{}',false);
    r a_result:=ok;
    doc t_doc;
    dept t_dept;
    empty uuid;
    stock t_accum;
    stocks t_accum[];
    measure t_measure;
    batch t_measure[];
    contact t_contact;
    contacts t_contact[];
    member jsonb;
    tid text;
    reply jsonb;
    candidate jsonb;
    bad text;
BEGIN
    SELECT id,id,email,debug INTO STRICT ctx.real_user_ref,ctx.current_user_ref,ctx.email,ctx.is_debug
        FROM a_auth_user WHERE email='1@localhost' AND dba;
    ctx.site:=a_runtime_site_ref(1::smallint);
    ctx.request_id:=gen_random_uuid();
    ctx.request_mode:='dba';
    CALL a_set_user_context(ctx);
    IF (SELECT count(*) FROM a_type_field_map WHERE owner_name IN ('t_accum','t_measure','t_contact')
            AND deny_incomplete_values)<>6 THEN
        RAISE EXCEPTION 'Lost required dimensions';
    END IF;
    SELECT a_accounting_empty_uuid(id) INTO STRICT empty FROM a_type_map WHERE type_name='t_dept' AND t_typ='t';
    dept.code$:='D'; dept.description$:='Dept'; dept.version$:=0;
    CALL a_call_save_obj(ctx,r,dept);
    PERFORM pg_temp.check_result(r);
    doc.code$:='DOC-1'; doc.date$:='2025-03-01'; doc.is_deleted$:=false; doc.version$:=0;
    CALL a_call_save_obj(ctx,r,doc);
    PERFORM pg_temp.check_result(r);
    stock.rn$:=1; stock.active$:=true; stock.is_debit$:=true; stock.period$:=doc.date$;
    stock.recorder$:=doc.ref$; stock.dept$:=dept.ref$; stock.amount$:=9;
    stocks:=ARRAY[stock];
    CALL a_call_save_register_set(ctx,r,doc.ref$,stocks,'replace');
    PERFORM pg_temp.check_result(r);
    stock.dept$:=empty; stock.amount$:=2; stock.rn$:=2;
    stocks:=ARRAY[stock];
    CALL a_call_save_register_set(ctx,r,doc.ref$,stocks,'append');
    PERFORM pg_temp.check_result(r,'t_accum.dept$ cannot be empty');
    r:=ok;
    stock.rn$:=1;
    stocks:=ARRAY[stock];
    CALL a_call_save_register_set(ctx,r,doc.ref$,stocks,'replace');
    PERFORM pg_temp.check_result(r,'t_accum.dept$ cannot be empty');
    IF (SELECT amount$ FROM t_accum) IS DISTINCT FROM 9 OR
        (SELECT amount$ FROM t_accum$balance WHERE period$='3999-11-01') IS DISTINCT FROM 9 OR
        (SELECT count(*) FROM t_accum WHERE dept$=dept.ref$)<>1 THEN
        RAISE EXCEPTION 'Rejected a replacement but changed stored records';
    END IF;
    r:=ok;
    stocks:=ARRAY[stock];
    CALL a_call_save_register_set(ctx,r,doc.ref$,stocks,'replace',in_load_mode=>true);
    PERFORM pg_temp.check_result(r);
    IF (SELECT count(*) FROM t_accum WHERE dept$=empty)<>1 THEN RAISE EXCEPTION 'Missing loaded row'; END IF;
    stocks:=ARRAY[stock];
    CALL a_call_save_register_set(ctx,r,doc.ref$,stocks,'delete');
    PERFORM pg_temp.check_result(r);
    IF EXISTS (SELECT FROM t_accum) THEN RAISE EXCEPTION 'Delete retained loaded data'; END IF;

    measure.marker$:='A'; measure.level$:=-1; measure.since$:=doc.date$;
    measure.enabled$:=false; measure.amount$:=0;
    batch:=ARRAY[measure];
    CALL a_call_save_info_register(ctx,r,batch);
    PERFORM pg_temp.check_result(r);
    SELECT id INTO STRICT tid FROM a_type_map WHERE type_name='t_measure' AND t_typ='t';
    FOREACH bad IN ARRAY ARRAY['marker$','level$','since$'] LOOP
        r:=ok;
        batch:=ARRAY[measure];
        IF bad='marker$' THEN batch[1].marker$:=E' \t ';
        ELSIF bad='level$' THEN batch[1].level$:=0;
        ELSE batch[1].since$:='0001-01-01'; END IF;
        CALL a_call_save_info_register(ctx,r,batch);
        PERFORM pg_temp.check_result(r,'t_measure.'||bad||' cannot be empty');
        IF (SELECT count(*) FROM t_measure)<>1 THEN RAISE EXCEPTION 'Invalid batch was saved'; END IF;
    END LOOP;
    candidate:='{"1":"B","2":0,"3":"2025-03-02T00:00:00.000Z","4":false,"5":0}';
    r:=ok;
    CALL a_call_json_info_register_editor(ctx,r,tid,'create',candidate-'5',NULL,candidate,reply);
    PERFORM pg_temp.check_result(r,'t_measure.level$ cannot be empty');
    r:=ok;
    candidate:=candidate||'{"2":1}';
    CALL a_call_json_info_register_editor(ctx,r,tid,'create',candidate-'5',NULL,candidate,reply);
    PERFORM pg_temp.check_result(r);
    CALL a_call_json_info_register_editor(ctx,r,tid,'update',reply->'key',reply->'expected','{"2":0}',reply);
    PERFORM pg_temp.check_result(r,'t_measure.level$ cannot be empty');
    IF (SELECT count(*) FROM t_measure WHERE level$<>0 AND NOT enabled$)<>2 THEN
        RAISE EXCEPTION 'A false Boolean must remain a valid dimension';
    END IF;
    r:=ok;
    candidate:=candidate||'{"1":"hidden"}';
    CALL a_call_json_info_register_editor(ctx,r,tid,'create',candidate-'5',NULL,candidate,reply);
    PERFORM pg_temp.check_result(r,'Register write is not allowed');
    r:=ok;
    measure.level$:=0;
    batch:=ARRAY[measure];
    CALL a_call_save_info_register(ctx,r,batch,in_load_mode=>true);
    PERFORM pg_temp.check_result(r);
    CALL a_call_json_info_register(ctx,r,tid,'delete',
        '[{"1":"A","2":0,"3":"2025-03-01T00:00:00.000Z","4":false}]','{}',reply);
    PERFORM pg_temp.check_result(r);
    IF EXISTS (SELECT FROM t_measure WHERE level$=0) THEN RAISE EXCEPTION 'Invalid key not deleted'; END IF;

    contact.recorder$:=doc.ref$; contact.rn$:=1; contact.period$:=doc.date$; contact.active$:=true;
    FOREACH member IN ARRAY ARRAY['{}'::jsonb,'{"s":""}','{"n":0}','{"t":"0001-01-01T00:00:00"}',jsonb_build_object('r',empty)] LOOP
        r:=ok;
        contact.party$:=jsonb_populate_record(NULL::t_sc_val,member);
        contacts:=ARRAY[contact];
        CALL a_call_save_register_set(ctx,r,doc.ref$,contacts,'replace');
        PERFORM pg_temp.check_result(r,'t_contact.party$ cannot be empty');
    END LOOP;
    FOREACH member IN ARRAY ARRAY['{"b":false}'::jsonb,'{"s":"A"}','{"n":2}','{"t":"2025-01-01T00:00:00"}',jsonb_build_object('r',dept.ref$)] LOOP
        r:=ok;
        contact.party$:=jsonb_populate_record(NULL::t_sc_val,member);
        contacts:=ARRAY[contact];
        CALL a_call_save_register_set(ctx,r,doc.ref$,contacts,'replace');
        PERFORM pg_temp.check_result(r);
    END LOOP;
    -- The decision must use the final typed candidate produced by BeforeWrite.
    contact.party$:=jsonb_populate_record(NULL::t_sc_val,'{}');
    contacts:=ARRAY[contact];
    CALL a_call_save_register_set(ctx,r,doc.ref$,contacts,'replace','{"party":{"s":"filled"}}');
    PERFORM pg_temp.check_result(r);
    CALL a_call_save_register_set(ctx,r,doc.ref$,contacts,'replace','{"party":{"s":""}}');
    PERFORM pg_temp.check_result(r,'t_contact.party$ cannot be empty');
    IF (SELECT (party$).s FROM t_contact) IS DISTINCT FROM 'filled' THEN
        RAISE EXCEPTION 'BeforeWrite changed the previous data on refusal';
    END IF;
END $checks$;
SELECT 'ok';
ROLLBACK;
