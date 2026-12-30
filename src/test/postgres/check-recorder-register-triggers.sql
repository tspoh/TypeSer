-- Install the record-set fixture, publish, then run with psql. For p1 add -v test_schema=dev_p1.
\set ON_ERROR_STOP on
BEGIN;
\if :{?test_schema}
SET LOCAL search_path = :"test_schema", pg_temp;
\else
SET LOCAL search_path = demo_typeser, pg_temp;
\endif
SET LOCAL plpgsql.check_asserts = on;
SET LOCAL typeser.environment = 'dev';
CREATE TEMP TABLE rrw_trace(n bigint GENERATED ALWAYS AS IDENTITY, phase text, reg text, operation text,
    recorder uuid, params jsonb, load_mode boolean NOT NULL, old_rows jsonb, rows jsonb, original_keys jsonb, final_keys jsonb);
CREATE TEMP TABLE rrw_probe(action text, reg text, other uuid);
CREATE TEMP SEQUENCE rrw_owner_calls;
CREATE TEMP TABLE rrw_side(phase text);
CREATE FUNCTION pg_temp.actor() RETURNS a_ctx LANGUAGE plpgsql AS $$
DECLARE actor a_ctx;
BEGIN
    SELECT id INTO STRICT actor.current_user_ref FROM a_auth_user WHERE dba AND email='1@localhost';
    actor.real_user_ref:=actor.current_user_ref; actor.site:=a_runtime_site_ref(1::smallint);
    CALL a_set_user_context(actor);
    RETURN actor;
END $$;
CREATE FUNCTION pg_temp.tid(reg text) RETURNS text LANGUAGE sql STABLE STRICT AS $$
    SELECT id FROM a_type_map WHERE type_name=reg AND t_typ='t'
$$;
CREATE FUNCTION pg_temp.wire(reg text, named jsonb) RETURNS jsonb LANGUAGE sql STABLE AS $$
    SELECT jsonb_object_agg(field_id,named->field_name) FROM a_type_field_map
        WHERE owner_id=pg_temp.tid(reg) AND named ? field_name
$$;
CREATE FUNCTION pg_temp.movement(reg text, doc uuid, rn integer, warehouse text, qty integer, debit boolean DEFAULT true)
RETURNS jsonb LANGUAGE sql STABLE AS $$
    SELECT pg_temp.wire(reg,jsonb_build_object('recorder$',doc,'rn$',rn,'warehouse$',warehouse,'quantity$',qty,
        'active$',true,'is_debit$',debit,'period$','2041-01-07T08:43:19Z'))
$$;
CREATE FUNCTION pg_temp.save_set(reg text, op text, doc uuid, rows jsonb, params jsonb DEFAULT NULL,
    load_mode boolean DEFAULT false, refused text DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE r a_result; out_rows jsonb; msg text[];
BEGIN
    CALL a_call_json_register_set(pg_temp.actor(),r,pg_temp.tid(reg),op,doc,rows,out_rows,params,load_mode);
    SELECT array_agg(substr(m,3)::jsonb->>'text') INTO msg FROM unnest(r.msg) m WHERE left(m,2)='e:';
    IF refused IS NULL THEN
        IF r.failed THEN RAISE EXCEPTION 'Unexpected % % refusal: %',reg,op,r.msg; END IF;
    ELSE
        ASSERT r.failed AND out_rows='[]' AND cardinality(msg)=1 AND msg[1] LIKE refused, format('Expected %s, got %s',refused,r.msg);
    END IF;
    RETURN out_rows;
END $$;

-- Keep the published dispatchers, their ordering and the original application procedures.
-- Instrument just the fixture's hooks inside this rolled-back transaction.
ALTER PROCEDURE event_rrw_validate(a_ctx,a_result,a_register_before_write_ctx,anyarray,anyarray) RENAME TO rrw_original_before;
ALTER PROCEDURE event_rrw_observe(a_ctx,a_result,a_register_on_write_ctx,anyarray,anyarray,anyarray) RENAME TO rrw_original_after;
ALTER PROCEDURE event_rrw_stock$prepare(a_ctx,a_result,a_register_before_write_ctx,anyarray,anyarray) RENAME TO rrw_original_prepare;
ALTER PROCEDURE event_rrw_stock$balance(a_ctx,a_result,a_register_on_write_ctx,anyarray,anyarray,anyarray) RENAME TO rrw_original_balance;
CREATE PROCEDURE event_rrw_stock$prepare(IN ctx a_ctx, INOUT result a_result, INOUT w a_register_before_write_ctx, IN old_rows anyarray, INOUT new_rows anyarray) LANGUAGE plpgsql AS $$
BEGIN PERFORM nextval('pg_temp.rrw_owner_calls'); CALL rrw_original_prepare(ctx,result,w,old_rows,new_rows); END $$;
CREATE PROCEDURE event_rrw_stock$balance(IN ctx a_ctx, INOUT result a_result, INOUT w a_register_on_write_ctx, IN old_rows anyarray, IN stored_rows anyarray, INOUT memory_rows anyarray) LANGUAGE plpgsql AS $$
BEGIN PERFORM nextval('pg_temp.rrw_owner_calls'); CALL rrw_original_balance(ctx,result,w,old_rows,stored_rows,memory_rows); END $$;

CREATE PROCEDURE event_rrw_validate(IN ctx a_ctx, INOUT result a_result, INOUT w a_register_before_write_ctx, IN old_rows anyarray, INOUT new_rows anyarray) LANGUAGE plpgsql AS $$
DECLARE register_name text; action text; foreign_doc uuid; previous jsonb; candidate jsonb;
BEGIN
    CALL rrw_original_before(ctx,result,w,old_rows,new_rows);
    SELECT type_name INTO STRICT register_name FROM a_type_map WHERE id=w.type_id;
    SELECT p.action,p.other INTO action,foreign_doc FROM pg_temp.rrw_probe p WHERE p.reg=register_name;
    previous:=to_jsonb(old_rows);
    candidate:=to_jsonb(new_rows);
    INSERT INTO pg_temp.rrw_trace(phase,reg,operation,recorder,params,load_mode,old_rows,rows,original_keys)
        VALUES('before',register_name,w.operation,w.recorder,w.params,w.load_mode,previous,candidate,w.original_keys);
    IF action IN ('nested','side') THEN INSERT INTO pg_temp.rrw_side VALUES('before'); END IF;
    CASE action
    WHEN 'old_before' THEN old_rows:=NULL;
    WHEN 'refuse_before' THEN CALL a_log_error(result.msg,result.failed,'Before refused');
    WHEN 'serialization' THEN RAISE serialization_failure USING MESSAGE='Retry recorder transaction';
    WHEN 'deadlock' THEN RAISE deadlock_detected USING MESSAGE='Retry recorder transaction';
    WHEN 'bare_r1001' THEN RAISE EXCEPTION USING ERRCODE='R1001',MESSAGE='Application R1001';
    WHEN 'empty' THEN new_rows:=new_rows[1:0];
    WHEN 'add' THEN new_rows:=array_append(new_rows,jsonb_populate_record(new_rows[1],jsonb_build_object(
        'recorder$',w.recorder,'rn$',77,'active$',true,'is_debit$',true,'period$',timestamp '2041-01-07','warehouse$','generated','quantity$',4)));
    WHEN 'renumber' THEN new_rows:=ARRAY(SELECT jsonb_populate_record(r,jsonb_build_object('rn$',100-r.rn$)) FROM unnest(new_rows) r);
    WHEN 'other_doc' THEN new_rows:=ARRAY(SELECT jsonb_populate_record(r,jsonb_build_object('recorder$',foreign_doc)) FROM unnest(new_rows) r);
    WHEN 'empty_doc' THEN new_rows:=ARRAY(SELECT jsonb_populate_record(r,jsonb_build_object('recorder$',('00000000-0000-0000-0000-00000000'||right(w.recorder::text,4))::uuid)) FROM unnest(new_rows) r);
    WHEN 'null_doc' THEN new_rows:=ARRAY(SELECT jsonb_populate_record(r,jsonb_build_object('recorder$',NULL)) FROM unnest(new_rows) r);
    WHEN 'same_rn' THEN new_rows:=ARRAY(SELECT jsonb_populate_record(r,jsonb_build_object('rn$',1)) FROM unnest(new_rows) r);
    WHEN 'null_rn' THEN new_rows:=ARRAY(SELECT jsonb_populate_record(r,jsonb_build_object('rn$',NULL)) FROM unnest(new_rows) r);
    WHEN 'null_active' THEN new_rows:=ARRAY(SELECT jsonb_populate_record(r,jsonb_build_object('active$',NULL)) FROM unnest(new_rows) r);
    WHEN 'null_period' THEN new_rows:=ARRAY(SELECT jsonb_populate_record(r,jsonb_build_object('period$',NULL)) FROM unnest(new_rows) r);
    WHEN 'null_debit' THEN new_rows:=ARRAY(SELECT jsonb_populate_record(r,jsonb_build_object('is_debit$',NULL)) FROM unnest(new_rows) r);
    WHEN 'calendar' THEN new_rows:=ARRAY(SELECT jsonb_populate_record(r,jsonb_build_object('period$',timestamp '2041-02-14 12:34:56')) FROM unnest(new_rows) r);
    ELSE NULL;
    END CASE;
END $$;

CREATE PROCEDURE event_rrw_observe(IN ctx a_ctx, INOUT result a_result, INOUT w a_register_on_write_ctx, IN old_rows anyarray, IN stored_rows anyarray, INOUT memory_rows anyarray) LANGUAGE plpgsql AS $$
DECLARE register_name text; action text; previous jsonb; stored jsonb; nested_rows jsonb; amount numeric;
BEGIN
    CALL rrw_original_after(ctx,result,w,old_rows,stored_rows,memory_rows);
    SELECT type_name INTO STRICT register_name FROM a_type_map WHERE id=w.type_id;
    SELECT p.action INTO action FROM pg_temp.rrw_probe p WHERE p.reg=register_name;
    previous:=to_jsonb(old_rows);
    stored:=to_jsonb(stored_rows);
    INSERT INTO pg_temp.rrw_trace(phase,reg,operation,recorder,params,load_mode,old_rows,rows,original_keys,final_keys)
        VALUES('after',register_name,w.operation,w.recorder,w.params,w.load_mode,previous,stored,w.original_keys,w.final_keys);
    IF w.params ? 'expect' THEN
        CASE register_name
        WHEN 'rrw_turnover' THEN SELECT quantity$ INTO amount FROM rrw_turnover$turnover WHERE warehouse$=w.params->>'warehouse';
        WHEN 'rrw_stock' THEN SELECT quantity$ INTO amount FROM rrw_stock$balance WHERE warehouse$=w.params->>'warehouse';
        ELSE
            EXECUTE format('SELECT quantity$ FROM %I WHERE warehouse$=$1',register_name||'$slice_first') INTO amount USING w.params->>'warehouse';
            ASSERT amount=(w.params->>'first')::numeric, 'OnWrite must see updated first slice';
            EXECUTE format('SELECT quantity$ FROM %I WHERE warehouse$=$1',register_name||'$slice_last') INTO amount USING w.params->>'warehouse';
        END CASE;
        ASSERT amount IS NOT DISTINCT FROM (w.params->>'expect')::numeric, format('Stale auxiliary %s: %s',register_name,amount);
    END IF;
    CASE action
    WHEN 'old_after' THEN old_rows:=NULL;
    WHEN 'stored_after' THEN stored_rows:=NULL;
    WHEN 'refuse_after' THEN CALL a_log_error(result.msg,result.failed,'After refused');
    WHEN 'recurse' THEN
        CALL a_call_json_register_set(ctx,result,w.type_id,'append',w.recorder,'[]',nested_rows);
    WHEN 'nested' THEN
        INSERT INTO pg_temp.rrw_side VALUES('after');
        CALL a_call_json_register_set(ctx,result,pg_temp.tid('rrw_turnover'),'replace',w.recorder,
            jsonb_build_array(pg_temp.movement('rrw_turnover',w.recorder,1,'nested',9)),nested_rows);
    WHEN 'side' THEN INSERT INTO pg_temp.rrw_side VALUES('after');
    ELSE NULL;
    END CASE;
END $$;
CREATE FUNCTION pg_temp.probe(action text DEFAULT NULL, reg text DEFAULT 'rrw_stock', other uuid DEFAULT NULL) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
    DELETE FROM pg_temp.rrw_probe;
    IF action IS NOT NULL THEN INSERT INTO pg_temp.rrw_probe VALUES(action,reg,other); END IF;
END $$;


DO $changes$
DECLARE
    a uuid:=a_uuid_v7(right(pg_temp.tid('rrw_document'),4)); b uuid:=a_uuid_v7(right(a::text,4));
    first_row jsonb:=pg_temp.movement('rrw_stock',a,1,'initial',3); second_row jsonb:=pg_temp.movement('rrw_stock',a,2,'initial',4);
    third_row jsonb:=pg_temp.movement('rrw_stock',a,3,'initial',2); reply jsonb; batch rrw_stock[];
    t rrw_trace; r a_result; choice record; before_count bigint; trace_size bigint; initial jsonb;
    catalog_inserts bigint;
BEGIN
    INSERT INTO rrw_document("ref$","code$","date$","version$","is_deleted$") VALUES
        (a,71001,'2041-01-07',1,false),(b,71002,'2041-01-07',1,false);
    catalog_inserts:=pg_stat_get_xact_tuples_inserted('pg_class'::regclass);
    reply:=pg_temp.save_set('rrw_stock','replace',a,jsonb_build_array(third_row,first_row,second_row),
        '{"compact":true,"warehouse":"grouped","expect":9}',true);
    ASSERT pg_stat_get_xact_tuples_inserted('pg_class'::regclass)=catalog_inserts,'Recorder write created a relation';
    ASSERT jsonb_array_length(reply)=1 AND (SELECT quantity$=9 FROM rrw_stock WHERE recorder$=a);
    SELECT * INTO STRICT t FROM rrw_trace WHERE phase='before';
    ASSERT t.recorder=a AND t.operation='replace' AND t.load_mode AND t.params->>'warehouse'='grouped' AND t.old_rows='[]';
    ASSERT t.original_keys=jsonb_build_array(jsonb_build_object('-14',a,'-12',3),jsonb_build_object('-14',a,'-12',1),jsonb_build_object('-14',a,'-12',2));
    SELECT * INTO STRICT t FROM rrw_trace WHERE phase='after';
    ASSERT t.final_keys=jsonb_build_array(jsonb_build_object('-14',a,'-12',1)) AND t.rows->0->>'warehouse$'='grouped' AND t.load_mode;
    PERFORM pg_temp.probe('add');
    SELECT array_agg(s) INTO batch FROM rrw_stock s WHERE recorder$=a;
    CALL a_call_save_register_set(pg_temp.actor(),r,a,batch,'replace','["typed"]',NULL);
    ASSERT r.failed IS NOT TRUE AND cardinality(batch)=2 AND batch[2].rn$=77;
    ASSERT (SELECT count(*)=2 FROM rrw_trace WHERE params='["typed"]' AND NOT load_mode);
    PERFORM pg_temp.probe('renumber');
    reply:=pg_temp.save_set('rrw_stock','replace',a,jsonb_build_array(first_row,second_row));
    ASSERT reply->0->>'-12'='98' AND reply->1->>'-12'='99';
    SELECT * INTO STRICT t FROM rrw_trace ORDER BY n DESC LIMIT 1;
    ASSERT t.final_keys=jsonb_build_array(jsonb_build_object('-14',a,'-12',98),jsonb_build_object('-14',a,'-12',99));
    PERFORM pg_temp.probe('empty');
    ASSERT pg_temp.save_set('rrw_stock','replace',a,jsonb_build_array(first_row))='[]';
    ASSERT (SELECT count(*)=3 AND bool_and(quantity$=0) FROM rrw_stock$balance
            WHERE warehouse$ IN ('grouped','initial','generated'));
    PERFORM pg_temp.probe('add');
    ASSERT jsonb_array_length(pg_temp.save_set('rrw_stock','replace',a,'[]'))=1;
    ASSERT jsonb_array_length(pg_temp.save_set('rrw_stock','append',b,'[]'))=1;
    PERFORM pg_temp.probe();
    ASSERT jsonb_array_length(pg_temp.save_set('rrw_stock','append',a,'[]'))=1;
    SELECT * INTO STRICT t FROM rrw_trace ORDER BY n DESC LIMIT 1;
    ASSERT t.operation='append' AND t.old_rows='[]' AND t.rows='[]' AND t.final_keys='[]';
    SELECT count(*) INTO trace_size FROM rrw_trace;
    ASSERT jsonb_array_length(pg_temp.save_set('rrw_stock','delete',a,'[]'))=1 AND (SELECT count(*) FROM rrw_trace)=trace_size;
    reply:=pg_temp.save_set('rrw_stock','delete',a,jsonb_build_array(jsonb_build_object('-14',a,'-12',77)));
    ASSERT reply='[]';
    SELECT * INTO STRICT t FROM rrw_trace ORDER BY n DESC LIMIT 1;
    ASSERT t.operation='delete' AND t.final_keys='[]' AND t.old_rows=t.rows AND jsonb_array_length(t.rows)=1;
    SELECT * INTO STRICT t FROM rrw_trace WHERE phase='before' ORDER BY n DESC LIMIT 1;
    ASSERT t.rows IS NULL AND t.old_rows->0->>'rn$'='77';

    FOR choice IN SELECT * FROM (VALUES ('other_doc'),('empty_doc')) AS x(action) LOOP
        PERFORM pg_temp.probe(choice.action,'rrw_stock',b);
        reply:=pg_temp.save_set('rrw_stock','replace',a,jsonb_build_array(first_row,second_row));
        ASSERT jsonb_array_length(reply)=2 AND reply->0->>'-14'=a::text AND reply->1->>'-14'=a::text;
        SELECT * INTO STRICT t FROM rrw_trace ORDER BY n DESC LIMIT 1;
        ASSERT t.phase='after' AND NOT t.load_mode AND t.recorder=a AND jsonb_array_length(t.rows)=2 AND
            NOT EXISTS (SELECT FROM jsonb_array_elements(t.rows) e WHERE e->>'recorder$' IS DISTINCT FROM a::text);
        PERFORM pg_temp.save_set('rrw_stock','append',a,jsonb_build_array(third_row),NULL,false,
            'Register row recorder is outside the requested scope');
    END LOOP;
    PERFORM pg_temp.probe();
    initial:=pg_temp.save_set('rrw_stock','replace',a,jsonb_build_array(first_row));
    -- Rebinding an input argument cannot change the writer's snapshots.
    FOR choice IN SELECT * FROM (VALUES ('old_before'),('old_after'),('stored_after')) AS x(action) LOOP
        PERFORM pg_temp.probe(choice.action);
        ASSERT pg_temp.save_set('rrw_stock','replace',a,jsonb_build_array(first_row))=initial,choice.action;
        ASSERT pg_temp.save_set('rrw_stock','read',a,'[]')=initial;
        SELECT * INTO STRICT t FROM rrw_trace ORDER BY n DESC LIMIT 1;
        ASSERT t.phase='after' AND t.old_rows=t.rows AND jsonb_array_length(t.rows)=1;
    END LOOP;
    FOR choice IN SELECT * FROM (VALUES
        ('null_doc','Register row recorder is outside the requested scope'),('null_rn','Duplicate recorder and row number in register set'),
        ('same_rn','Duplicate recorder and row number in register set'),('null_period','Register period$ cannot be null'),
        ('null_active','Register active$ cannot be null'), ('null_debit','Register is_debit$ cannot be null'),
        ('recurse','Recursive write to the same recorder register is not allowed'),
        ('bare_r1001','Application R1001')) AS x(action,reason)
    LOOP
        PERFORM pg_temp.probe(choice.action,'rrw_stock',b);
        PERFORM pg_temp.save_set('rrw_stock','replace',a,jsonb_build_array(first_row,second_row),NULL,false,choice.reason);
        ASSERT pg_temp.save_set('rrw_stock','read',a,'[]')=initial, choice.action;
    END LOOP;
    FOR choice IN SELECT * FROM (VALUES ('serialization','40001'),('deadlock','40P01')) AS x(action,state) LOOP
        PERFORM pg_temp.probe(choice.action);
        BEGIN
            PERFORM pg_temp.save_set('rrw_stock','replace',a,jsonb_build_array(first_row));
            RAISE EXCEPTION 'Expected caller-visible transaction retry';
        EXCEPTION WHEN serialization_failure OR deadlock_detected THEN
            ASSERT SQLSTATE=choice.state;
        END;
    END LOOP;
    PERFORM pg_temp.probe('same_rn');
    PERFORM pg_temp.save_set('rrw_stock','append',a,jsonb_build_array(second_row),NULL,false,'Duplicate recorder and row number in register set');
    PERFORM pg_temp.probe('refuse_before');
    SELECT last_value INTO before_count FROM rrw_owner_calls;
    PERFORM pg_temp.save_set('rrw_stock','replace',a,'[]',NULL,false,'Before refused');
    ASSERT (SELECT last_value FROM rrw_owner_calls)=before_count, 'First BeforeWrite refusal stops the owner';
    PERFORM pg_temp.probe('refuse_after');
    PERFORM pg_temp.save_set('rrw_stock','replace',a,'[]',NULL,false,'After refused');
    ASSERT (SELECT last_value FROM rrw_owner_calls)=before_count+1, 'First OnWrite refusal stops the owner';

    PERFORM pg_temp.probe('nested');
    PERFORM pg_temp.save_set('rrw_stock','replace',a,jsonb_build_array(first_row),'[42]',true);
    ASSERT (SELECT quantity$=9 FROM rrw_turnover$turnover WHERE warehouse$='nested');
    ASSERT (SELECT count(*)=2 FROM rrw_trace WHERE reg='rrw_turnover' AND recorder=a AND params IS NULL AND NOT load_mode);
    ASSERT (SELECT count(*)=2 FROM rrw_side);
    -- The nested turnover is replaced as part of the failing stock write. Its rows, totals and traces must roll back.
    PERFORM pg_temp.save_set('rrw_turnover','replace',a,jsonb_build_array(pg_temp.movement('rrw_turnover',a,1,'nested',17)));
    SELECT count(*) INTO trace_size FROM rrw_trace;
    PERFORM pg_temp.save_set('rrw_stock','replace',a,jsonb_build_array(pg_temp.movement('rrw_stock',a,2,'loss',30,false)),
        NULL,false,'Negative stock');
    ASSERT (SELECT quantity$=17 FROM rrw_turnover$turnover WHERE warehouse$='nested') AND (SELECT count(*)=2 FROM rrw_side);
    ASSERT (SELECT count(*) FROM rrw_trace)=trace_size AND pg_temp.save_set('rrw_stock','read',a,'[]')=initial;
    ASSERT (SELECT quantity$=3 FROM rrw_stock$balance WHERE warehouse$='initial') AND NOT EXISTS (SELECT FROM rrw_stock$balance WHERE warehouse$='loss');
    PERFORM pg_temp.probe();
    PERFORM pg_temp.save_set('rrw_stock','replace',b,jsonb_build_array(pg_temp.movement('rrw_stock',b,1,'initial',2,false)));
    PERFORM pg_temp.save_set('rrw_stock','replace',a,'[]',NULL,false,'Negative stock');
    PERFORM pg_temp.save_set('rrw_stock','delete',a,jsonb_build_array(jsonb_build_object('-14',a,'-12',1)),NULL,false,'Negative stock');
    PERFORM pg_temp.save_set('rrw_stock','append',b,jsonb_build_array(pg_temp.movement('rrw_stock',b,2,'initial',5,false)),NULL,false,'Negative stock');
    ASSERT (SELECT quantity$=1 FROM rrw_stock$balance WHERE warehouse$='initial');
    ASSERT coalesce(current_setting('r1.recorder_register_write_stack',true),'')='';
    ASSERT NOT EXISTS (SELECT FROM pg_class WHERE relnamespace=pg_my_temp_schema() AND relname LIKE 'a_rreg_%');
END $changes$;

DO $information$
DECLARE
    a uuid:=a_uuid_v7(right(pg_temp.tid('rrw_document'),4)); b uuid:=a_uuid_v7(right(a::text,4));
    reg text; row1 jsonb; row2 jsonb; t rrw_trace; r a_result; answer jsonb; batch rrw_independent[];
BEGIN
    INSERT INTO rrw_document("ref$","code$","date$","version$","is_deleted$") VALUES
        (a,71003,'2041-02-10',1,false),(b,71004,'2041-02-11',1,false);
    FOREACH reg IN ARRAY ARRAY['rrw_turnover','rrw_daily','rrw_position'] LOOP
        row1:=pg_temp.movement(reg,a,1,'prior',21); row2:=pg_temp.movement(reg,a,2,'second',32);
        IF reg='rrw_daily' THEN PERFORM pg_temp.probe('calendar',reg); END IF;
        PERFORM pg_temp.save_set(reg,'replace',a,jsonb_build_array(row1),'{"warehouse":"observed","expect":21,"first":21}');
        IF reg='rrw_daily' THEN
            ASSERT (SELECT period$=timestamp '2041-02-14' FROM rrw_daily WHERE recorder$=a);
            PERFORM pg_temp.save_set(reg,'append',a,jsonb_build_array(row2),'{"warehouse":"observed"}',false,'Record with these key fields exists:%');
            PERFORM pg_temp.save_set(reg,'replace',b,jsonb_build_array(pg_temp.movement(reg,b,1,'will-move',3)),
                '{"warehouse":"observed"}',false,'Record with these key fields exists:%');
            PERFORM pg_temp.save_set(reg,'replace',a,jsonb_build_array(row1,row2),'{"warehouse":"observed"}',false,'Record with these key fields exists:%');
        ELSIF reg='rrw_position' THEN
            PERFORM pg_temp.save_set(reg,'append',b,jsonb_build_array(pg_temp.movement(reg,b,1,'second',32) || jsonb_build_object('-13','2041-01-08T08:00:00Z')),
                '{"warehouse":"observed","expect":32,"first":21}');
        END IF;
        PERFORM pg_temp.probe();
    END LOOP;
    row1:=pg_temp.wire('rrw_independent','{"warehouse$":"ind","quantity$":8}');
    CALL a_call_json_info_register(pg_temp.actor(),r,pg_temp.tid('rrw_independent'),'write',jsonb_build_array(row1),'{}',answer,'{"direct":1}',true);
    ASSERT r.failed IS NOT TRUE AND (SELECT count(*)=2 FROM rrw_trace tr WHERE tr.reg='rrw_independent' AND recorder IS NULL AND params='{"direct":1}' AND load_mode);
    SELECT array_agg(s) INTO batch FROM rrw_independent s WHERE warehouse$='ind';
    CALL a_call_save_info_register(pg_temp.actor(),r,batch,'["typed"]',NULL);
    ASSERT r.failed IS NOT TRUE AND cardinality(batch)=1 AND (SELECT count(*)=2 FROM rrw_trace tr WHERE tr.reg='rrw_independent' AND params='["typed"]' AND NOT load_mode);
    CALL a_call_json_info_register(pg_temp.actor(),r,pg_temp.tid('rrw_independent'),'delete',
        jsonb_build_array(pg_temp.wire('rrw_independent','{"warehouse$":"ind"}')),'{}',answer);
    ASSERT r.failed IS NOT TRUE AND (SELECT count(*)=2 FROM rrw_trace tr WHERE tr.reg='rrw_independent' AND operation='delete' AND params IS NULL AND NOT load_mode);
END $information$;

DO $document$
DECLARE
    doc rrw_document; blank rrw_document; r a_result; removed boolean; reg text; action text; reads bigint;
    actual text[]; expected text[]; reply jsonb; before_cleanup bigint;
BEGIN
    INSERT INTO rrw_document("ref$","code$","date$","version$","is_deleted$") VALUES
        (a_uuid_v7(right(pg_temp.tid('rrw_document'),4)),71005,'2041-03-01',1,true) RETURNING * INTO doc;
    INSERT INTO rrw_document("ref$","code$","date$","version$","is_deleted$") VALUES
        (a_uuid_v7(right(pg_temp.tid('rrw_document'),4)),71006,'2041-03-02',1,true) RETURNING * INTO blank;
    SELECT count(*) INTO reads FROM rrw_trace;
    CALL a_call_delete_obj(pg_temp.actor(),r,blank,removed);
    ASSERT removed AND (SELECT count(*) FROM rrw_trace)=reads+8 AND
        (SELECT count(DISTINCT (rrw_trace.reg,phase))=8 AND bool_and(operation='replace' AND NOT load_mode
            AND old_rows='[]' AND rows='[]') FROM rrw_trace WHERE recorder=blank.ref$),
        'Ordinary deletion writes all four empty sets even on an unposted document';
    FOREACH reg IN ARRAY ARRAY['rrw_stock','rrw_turnover','rrw_daily','rrw_position'] LOOP
        PERFORM pg_temp.save_set(reg,'replace',doc.ref$,jsonb_build_array(pg_temp.movement(reg,doc.ref$,1,'deletion',6)));
    END LOOP;
    SELECT count(*),max(n) INTO reads,before_cleanup FROM rrw_trace;
    FOREACH action IN ARRAY ARRAY['refuse_before','refuse_after','add'] LOOP
        PERFORM pg_temp.probe(action);
        r:=NULL;
        CALL a_call_delete_obj(pg_temp.actor(),r,doc,removed,false);
        ASSERT NOT removed AND r.failed AND cardinality(r.msg)=1 AND
            substr(r.msg[1],3)::jsonb->>'text'=CASE action WHEN 'refuse_before' THEN 'Before refused' WHEN 'refuse_after' THEN 'After refused'
                ELSE 'The recorder was deleted or does not exist' END,
            format('Unexpected ordinary deletion for %s, removed=%s, result=%s',action,removed,r);
        ASSERT (SELECT count(*) FROM rrw_trace)=reads AND EXISTS (SELECT FROM rrw_document WHERE ref$=doc.ref$);
        ASSERT (SELECT quantity$=6 FROM rrw_stock$balance WHERE warehouse$='deletion') AND
            (SELECT quantity$=6 FROM rrw_turnover$turnover WHERE warehouse$='deletion') AND
            (SELECT quantity$=6 FROM rrw_daily$slice_first WHERE warehouse$='deletion') AND
            (SELECT quantity$=6 FROM rrw_position$slice_last WHERE warehouse$='deletion');
    END LOOP;
    PERFORM pg_temp.probe();
    r:=NULL;
    CALL a_call_delete_obj(pg_temp.actor(),r,doc,removed,false);
    ASSERT removed AND r.failed IS NOT TRUE AND NOT EXISTS (SELECT FROM rrw_document WHERE ref$=doc.ref$);
    SELECT array_agg(regname ORDER BY id) INTO expected FROM
        (SELECT type_name AS regname,id FROM a_type_map WHERE type_name IN ('rrw_stock','rrw_turnover','rrw_daily','rrw_position')) q;
    SELECT array_agg(t.reg ORDER BY n) INTO actual FROM rrw_trace t
        WHERE n>before_cleanup AND recorder=doc.ref$ AND t.phase='before' AND NOT load_mode AND params IS NULL;
    ASSERT actual=expected, 'Ordinary document cleanup uses register id order';
    ASSERT (SELECT count(*) FROM rrw_trace WHERE n>before_cleanup AND recorder=doc.ref$
        AND phase='after' AND NOT load_mode AND params IS NULL AND rows='[]')=4;
    FOREACH reg IN ARRAY expected LOOP
        ASSERT pg_temp.save_set(reg,'read',doc.ref$,'[]')='[]';
    END LOOP;
    ASSERT (SELECT quantity$=0 FROM rrw_stock$balance WHERE warehouse$='deletion') AND
        NOT EXISTS (SELECT FROM rrw_turnover$turnover WHERE warehouse$='deletion') AND
        NOT EXISTS (SELECT FROM rrw_daily$slice_first WHERE warehouse$='deletion') AND
        NOT EXISTS (SELECT FROM rrw_position$slice_last WHERE warehouse$='deletion');

    -- In a trusted load the document and the register sets are independent.
    INSERT INTO rrw_document("ref$","code$","date$","version$","is_deleted$") VALUES
        (a_uuid_v7(right(pg_temp.tid('rrw_document'),4)),71007,'2041-03-03',1,true) RETURNING * INTO doc;
    FOREACH reg IN ARRAY expected LOOP
        PERFORM pg_temp.save_set(reg,'replace',doc.ref$,jsonb_build_array(pg_temp.movement(reg,doc.ref$,1,'retained',8)));
    END LOOP;
    SELECT count(*) INTO reads FROM rrw_trace;
    PERFORM pg_temp.probe('refuse_before');
    r:=NULL;
    CALL a_call_delete_obj(pg_temp.actor(),r,doc,removed,true);
    ASSERT removed AND r.failed IS NOT TRUE AND NOT EXISTS (SELECT FROM rrw_document WHERE ref$=doc.ref$);
    ASSERT (SELECT count(*) FROM rrw_trace)=reads, 'Load must not replace the recorder sets';
    FOREACH reg IN ARRAY expected LOOP
        reply:=pg_temp.save_set(reg,'read',doc.ref$,'[]');
        ASSERT jsonb_array_length(reply)=1;
    END LOOP;
    ASSERT (SELECT quantity$=8 FROM rrw_stock$balance WHERE warehouse$='retained') AND
        (SELECT quantity$=8 FROM rrw_turnover$turnover WHERE warehouse$='retained') AND
        (SELECT quantity$=8 FROM rrw_daily$slice_first WHERE warehouse$='retained') AND
        (SELECT quantity$=8 FROM rrw_position$slice_last WHERE warehouse$='retained');
END $document$;
ROLLBACK;
\echo PASS recorder register lifecycle, context, snapshots, locks, totals, refusal and document cleanup
