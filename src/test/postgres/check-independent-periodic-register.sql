-- After publishing the independent-periodic fixture in a disposable Tasks database.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL search_path = demo_typeser, pg_temp;
SET LOCAL plpgsql.check_asserts = on;

CREATE FUNCTION pg_temp.ipr_call(reg text, op text, body jsonb, should_fail text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE ctx a_ctx; result a_result; reply jsonb; tid text;
BEGIN
    SELECT id INTO STRICT tid FROM a_type_map WHERE type_name = reg AND left(id,1) = '1';
    SELECT id INTO STRICT ctx.current_user_ref FROM a_auth_user WHERE dba AND email = '1@localhost';
    ctx.real_user_ref := ctx.current_user_ref; ctx.site := a_runtime_site_ref(2::smallint); ctx.is_debug := true;
    CALL a_set_user_context(ctx);
    result.failed := false;
    IF op IN ('write','remove') THEN
        CALL a_call_json_info_register(ctx, result, tid, CASE op WHEN 'remove' THEN 'delete' ELSE op END, body, '{}', reply);
    ELSE
        CALL a_call_www_info_register(ctx, result, jsonb_build_object('type_id',tid,'operation',op) || body, reply);
        reply := reply -> 'data';
    END IF;
    IF should_fail IS NULL AND result.failed OR should_fail IS NOT NULL AND
        (NOT result.failed OR result.msg::text NOT ILIKE '%' || should_fail || '%') THEN
        RAISE EXCEPTION 'Unexpected result for % %: %, %', reg, op, result.failed, result.msg;
    END IF;
    RETURN reply;
END $$;

-- Exercise all six published definitions, including the physical PK ordering and both native slice heaps.
DO $$
DECLARE t record; x jsonb; key_part jsonb; selected jsonb; editor jsonb; expected_period text; k text[];
BEGIN
    ASSERT a_info_register_period_row('{"-13":"2038-08-19T14:22:11Z"}','quarter')->>'-13'='2038-07-01T00:00:00.000Z';
    ASSERT a_info_register_period_row('{"-13":"2038-08-19T14:22:11Z"}','year')->>'-13'='2038-01-01T00:00:00.000Z';
    FOR t IN SELECT * FROM a_type_map WHERE type_name ~ '^ipr_(day|month|second)(_clock)?$' AND t_typ='t' LOOP
        key_part := CASE WHEN t.type_name LIKE '%clock' THEN '{}'::jsonb ELSE '{"1":"paper"}'::jsonb END;
        SELECT array_agg(a.attname::text ORDER BY n) INTO k FROM pg_index i
        CROSS JOIN LATERAL unnest(i.indkey) WITH ORDINALITY keys(attnum,n)
        JOIN pg_attribute a ON a.attrelid=i.indrelid AND a.attnum=keys.attnum WHERE i.indrelid=t.class_oid AND i.indisprimary;
        ASSERT k = CASE WHEN key_part='{}' THEN ARRAY['period$'] ELSE ARRAY['period$','item$'] END, t.type_name || ' primary key';
        ASSERT EXISTS (SELECT FROM pg_index i JOIN pg_class ci ON ci.oid=i.indexrelid
            WHERE i.indrelid=t.class_oid AND ci.relname='ri_'||right(t.id,4)||'_key_period'
              AND (SELECT array_agg(a.attname::text ORDER BY n) FROM unnest(i.indkey) WITH ORDINALITY k(attnum,n)
                   JOIN pg_attribute a ON a.attrelid=i.indrelid AND a.attnum=k.attnum)=ARRAY['item$','period$'])
            = (key_part <> '{}'), t.type_name || ' reversed key index';
        FOR k IN SELECT array_agg(a.attname::text ORDER BY n)
            FROM a_type_map aux JOIN pg_index i ON i.indrelid=aux.class_oid AND i.indisprimary
            CROSS JOIN LATERAL unnest(i.indkey) WITH ORDINALITY keys(attnum,n)
            JOIN pg_attribute a ON a.attrelid=i.indrelid AND a.attnum=keys.attnum
            WHERE aux.id IN ('3'||right(t.id,4),'4'||right(t.id,4)) GROUP BY aux.id LOOP
            ASSERT k=CASE WHEN key_part='{}' THEN ARRAY['period$'] ELSE ARRAY['item$','period$'] END;
        END LOOP;
        EXECUTE format('CREATE POLICY ipr_test ON %I FOR ALL TO r1_runtime USING (%s) WITH CHECK (%s)', t.type_name,
            CASE WHEN key_part='{}' THEN 'true' ELSE 'item$ <> ''hidden''' END,
            CASE WHEN key_part='{}' THEN 'true' ELSE 'item$ <> ''hidden''' END);
        expected_period := CASE t.register_periodicity WHEN 'month' THEN '2038-03-01T00:00:00.000Z'
            WHEN 'day' THEN '2038-03-17T00:00:00.000Z' ELSE '2038-03-17T14:25:36.000Z' END;
        x := key_part || '{"-13":"2038-03-17T14:25:36.900Z","2":11}';
        selected := pg_temp.ipr_call(t.type_name,'write', jsonb_build_array(x));
        ASSERT selected->0->>'-13' = expected_period, t.type_name || ' write';
        selected := pg_temp.ipr_call(t.type_name,'read',jsonb_build_object('rows','[]'::jsonb,'filter',x - '2'));
        ASSERT jsonb_array_length(selected) = 1, t.type_name || ' normalized period filter';
        PERFORM pg_temp.ipr_call(t.type_name,'write', jsonb_build_array(x || '{"-13":"2038-04-17T14:25:36.900Z","2":22}'));
        selected := pg_temp.ipr_call(t.type_name,'slice_last',jsonb_build_object('filter',key_part,'at',expected_period,'inclusive',true));
        ASSERT (selected->0->>'2')::int = 11, t.type_name || ' last inclusive';
        selected := pg_temp.ipr_call(t.type_name,'slice_first',jsonb_build_object('filter',key_part,'at',expected_period,'inclusive',false));
        ASSERT (selected->0->>'2')::int = 22, t.type_name || ' first exclusive';
        selected := pg_temp.ipr_call(t.type_name,'slice_last',jsonb_build_object('filter',key_part,'at',expected_period,'inclusive',false));
        ASSERT selected='[]'::jsonb, t.type_name || ' last exclusive';
        selected := pg_temp.ipr_call(t.type_name,'load',jsonb_build_object('key',x - '2','expected',NULL,'candidate',NULL));
        ASSERT selected->'key'->>'-13' = expected_period, t.type_name || ' editor key';
        PERFORM pg_temp.ipr_call(t.type_name,'remove',jsonb_build_array(x - '2'));
        editor := pg_temp.ipr_call(t.type_name,'create',jsonb_build_object('key',x-'2','expected',NULL,'candidate',x));
        ASSERT editor->'key'->>'-13'=expected_period;
        editor := pg_temp.ipr_call(t.type_name,'update',jsonb_build_object('key',editor->'key','expected',editor->'expected',
            'candidate','{"-13":"2038-02-17T18:03:04.990Z","2":15}'::jsonb));
        ASSERT editor->'key'->>'-13' = CASE t.register_periodicity WHEN 'month' THEN '2038-02-01T00:00:00.000Z'
            WHEN 'day' THEN '2038-02-17T00:00:00.000Z' ELSE '2038-02-17T18:03:04.000Z' END;
        PERFORM pg_temp.ipr_call(t.type_name,'delete',jsonb_build_object('key',editor->'key','expected',editor->'expected','candidate',NULL));
        EXECUTE format('SELECT to_jsonb(t.price$) FROM %I t%s',t.type_name || '$slice_first', CASE WHEN key_part='{}' THEN '' ELSE ' WHERE item$=''paper''' END) INTO STRICT selected;
        ASSERT selected='22'::jsonb;
        EXECUTE format('SELECT to_jsonb(t.price$) FROM %I t%s',t.type_name || '$slice_last', CASE WHEN key_part='{}' THEN '' ELSE ' WHERE item$=''paper''' END) INTO STRICT selected;
        ASSERT selected='22'::jsonb;
    END LOOP;
    ASSERT (SELECT count(*) FROM a_type_map WHERE type_name ~ '^ipr_(day|month|second)(_clock)?$' AND t_typ='t')=6;
END $$;

DO $$
DECLARE row_a jsonb := '{"-13":"2038-05-04T08:03:04Z","1":"card","2":7}'; first_state jsonb;
    moved jsonb; plan record; rows jsonb; req jsonb;
BEGIN
    PERFORM pg_temp.ipr_call('ipr_day','slice_first','{"filter":{},"inclusive":true}', 'envelope');
    PERFORM pg_temp.ipr_call('demo_sku_value','slice_last','{"at":null,"filter":{},"inclusive":true}', 'calendar periodicity');
    PERFORM pg_temp.ipr_call('ipr_day','write',jsonb_build_array(row_a,row_a || '{"-13":"2038-05-04T18:00:00Z"}'),'duplicate');
    PERFORM pg_temp.ipr_call('ipr_day','write',jsonb_build_array(row_a || '{"-13":null}'),'period');
    first_state := pg_temp.ipr_call('ipr_day','create',jsonb_build_object('key',row_a-'2','expected',NULL,'candidate',row_a));
    PERFORM pg_temp.ipr_call('ipr_day','create',jsonb_build_object('key',row_a-'2','expected',NULL,'candidate',row_a),'key');
    req := jsonb_build_object('key',first_state->'key','expected',first_state->'expected','candidate','{"2":8}'::jsonb);
    moved := pg_temp.ipr_call('ipr_day','update',req);
    PERFORM pg_temp.ipr_call('ipr_day','update',req,'changed');
    req := jsonb_build_object('key',moved->'key','expected',moved->'expected');
    PERFORM pg_temp.ipr_call('ipr_day','update',req || '{"candidate":{"1":"hidden"}}','allowed');
    PERFORM pg_temp.ipr_call('ipr_day','update',req || '{"candidate":{"1":"paper","-13":"2038-04-17"}}','key');
    moved := pg_temp.ipr_call('ipr_day','update',req || '{"candidate":{"1":"next","-13":"2038-06-10T23:00:00Z"}}');
    ASSERT moved->'key' = '{"1":"next","-13":"2038-06-10T00:00:00.000Z"}';
    ASSERT NOT EXISTS (SELECT FROM ipr_day$slice_last WHERE item$='card');
    ASSERT EXISTS (SELECT FROM ipr_day$slice_first WHERE item$='next' AND price$=8);
    PERFORM pg_temp.ipr_call('ipr_day','delete',jsonb_build_object('key',moved->'key','expected',moved->'expected','candidate',NULL));
    ASSERT NOT EXISTS (SELECT FROM ipr_day$slice_first WHERE item$='next');
    PERFORM pg_temp.ipr_call('ipr_day','write','[{"1":"hidden","2":151,"-13":"2038-08-08"}]');
    ASSERT pg_temp.ipr_call('ipr_day','slice_last','{"filter":{"1":"hidden"},"at":null,"inclusive":true}')='[]';
    ASSERT pg_temp.ipr_call('ipr_day','read','{"rows":[],"filter":{"1":"hidden"}}')='[]';
    SELECT * INTO plan FROM a_register_virtual_source_plan('135e8','slice_last',
        '{"at":{"kind":"time","value":"2038-04-17T08:12:07.000Z"}}','rates');
    EXECUTE 'SELECT jsonb_agg((t.record_value).price$) FROM (' || plan.out_sql || ') t'
        INTO rows USING NULL,plan.out_bindings;
    ASSERT rows @> '[22]';
    ASSERT (SELECT price$ FROM slice_first(NULL::ipr_day) WHERE item$='paper') = 22;
    ASSERT (SELECT price$ FROM slice_last(NULL::ipr_day) WHERE item$='paper') = 22;
    FOR plan IN SELECT source_sql, view_ref FROM a_dynamic_view_map
        WHERE view_ref IN ('00000000-0000-0000-0000-0002360cffec','00000000-0000-0000-0000-0003360cffec') LOOP
        IF plan.view_ref='00000000-0000-0000-0000-0002360cffec' THEN
            req := jsonb_build_object('at','2038-04-16T12:00:00Z');
        ELSE
            req := jsonb_build_object('at',ROW('2038-04-17T12:00:00Z',NULL,true)::sys_register_boundary::text);
        END IF;
        EXECUTE 'SELECT to_jsonb(price$) FROM (' || plan.source_sql || ') q WHERE item$=''paper''' INTO STRICT rows USING NULL,req;
        ASSERT rows='22'::jsonb, 'Published register query in English or Russian';
    END LOOP;
    ASSERT (SELECT count(*) FROM a_dynamic_view_map WHERE view_ref IN
        ('00000000-0000-0000-0000-0002360cffec','00000000-0000-0000-0000-0003360cffec'))=2;
    BEGIN
        PERFORM a_register_decode_query_boundary('135e8','slice','position','{}'::jsonb);
        RAISE EXCEPTION 'Position was accepted';
    EXCEPTION WHEN raise_exception THEN
        IF SQLERRM NOT LIKE '%only time boundaries%' THEN RAISE; END IF;
    END;
    BEGIN
        PERFORM a_register_decode_query_boundary('135e8','slice','boundary',
            jsonb_build_object('1','2038-04-17T12:00:00Z','2',
                (SELECT a_uuid_v7(right(id,4)) FROM a_type_map WHERE typ='md_document' AND t_typ='t' ORDER BY id LIMIT 1), '3',true));
        RAISE EXCEPTION 'Boundary recorder was accepted';
    EXCEPTION WHEN raise_exception THEN
        IF SQLERRM NOT LIKE '%no recorder%' THEN RAISE; END IF;
    END;
    BEGIN
        PERFORM a_register_slice_relational_plan('135e8','last','2038-04-17'::timestamp,NULL::uuid,1::bigint,true,'{}',NULL);
        RAISE EXCEPTION 'Row number was accepted';
    EXCEPTION WHEN raise_exception THEN
        IF SQLERRM NOT LIKE '%no recorder or row position%' THEN RAISE; END IF;
    END;
    SELECT * INTO plan FROM a_register_virtual_join_plan((SELECT id FROM a_type_map WHERE type_name='demo_sku_stock$balance'),
        'balance','{}','135e9','slice_last','{}','left','{}','{}');
    EXECUTE 'SELECT jsonb_agg((t.right_value).price$) FROM (' || plan.out_sql || ') t' INTO rows USING NULL,plan.out_bindings;
    ASSERT rows @> '[22]';
END $$;
DO $$
DECLARE ctx a_ctx; res a_result; r ipr_month; batch ipr_month[]; clock_row ipr_month_clock; clock_batch ipr_month_clock[];
BEGIN
    SELECT id INTO STRICT ctx.current_user_ref FROM a_auth_user WHERE dba AND email='1@localhost';
    ctx.real_user_ref:=ctx.current_user_ref; ctx.site:=a_runtime_site_ref(2::smallint);
    CALL a_set_user_context(ctx);
    r.item$:='typed'; r.period$:='2039-05-22 11:17:00'; r.price$:=19;
    batch:=ARRAY[r];
    CALL a_call_save_info_register(ctx,res,batch);
    ASSERT NOT coalesce(res.failed,false) AND batch[1].period$='2039-05-01' AND batch[1].price$=19;
    clock_row.period$:='2039-07-12 22:00:00'; clock_row.price$:=23;
    clock_batch:=ARRAY[clock_row];
    CALL a_call_save_info_register(ctx,res,clock_batch);
    ASSERT NOT coalesce(res.failed,false) AND clock_batch[1].period$='2039-07-01' AND clock_batch[1].price$=23;
END $$;

-- Test hooks are installed only in this transaction. They inspect the same typed arrays
-- and result contract as configuration-owned handlers.
CREATE TEMP TABLE ipr_events(stage text, operation text, originals jsonb, final_keys jsonb);
CREATE OR REPLACE FUNCTION a_register_before_write_trigger_dispatch(in_trigger_name text, in_ctx a_ctx,
    in_result a_result, in_write_ctx a_register_before_write_ctx,
    in_old_rows anyarray, INOUT in_new_rows anyarray, OUT result a_result, OUT write_state jsonb) RETURNS record LANGUAGE plpgsql AS $$
DECLARE mode text := current_setting('test.ipr_hook',true); nested a_result; ignored jsonb;
BEGIN
    ASSERT in_write_ctx.recorder IS NULL AND in_write_ctx.params IS NULL AND in_write_ctx.load_mode IS FALSE;
    INSERT INTO pg_temp.ipr_events VALUES ('before',in_write_ctx.operation,in_write_ctx.original_keys,NULL);
    IF mode = 'recurse' THEN
        nested.failed := false;
        CALL a_call_json_info_register(in_ctx,nested,in_write_ctx.type_id,'write',
            '[{"1":"recursive","2":1,"-13":"2038-06-02"}]','{}',ignored);
        IF nested.failed THEN result:=nested; RETURN; END IF;
        RAISE EXCEPTION 'Nested same-register write succeeded';
    ELSIF mode = 'move' THEN
        in_new_rows:=ARRAY(SELECT jsonb_populate_record(r,jsonb_build_object('period$',timestamp '2038-07-03 21:42:01'))
            FROM unnest(in_new_rows) r);
    ELSIF mode = 'null' THEN
        in_new_rows:=ARRAY(SELECT jsonb_populate_record(r,'{"period$":null}') FROM unnest(in_new_rows) r);
    END IF;
    ASSERT in_write_ctx.write_state='{}'::jsonb;
    write_state:='{"before":1}';
    result:=in_result;
END $$;
CREATE OR REPLACE FUNCTION a_register_on_write_trigger_dispatch(in_trigger_name text, in_ctx a_ctx,
    in_result a_result, in_write_ctx a_register_on_write_ctx,
    in_old_rows anyarray, in_stored_rows anyarray, INOUT in_memory_rows anyarray, OUT result a_result, OUT write_state jsonb) RETURNS record LANGUAGE plpgsql AS $$
BEGIN
    ASSERT in_write_ctx.recorder IS NULL AND in_write_ctx.params IS NULL AND in_write_ctx.load_mode IS FALSE;
    INSERT INTO pg_temp.ipr_events VALUES ('after',in_write_ctx.operation,in_write_ctx.original_keys,in_write_ctx.final_keys);
    IF current_setting('test.ipr_hook',true)='move' AND NOT EXISTS
        (SELECT FROM ipr_day$slice_last WHERE item$='hook' AND period$='2038-07-03') THEN
        RAISE EXCEPTION 'OnWrite saw stale slice totals';
    END IF;
    ASSERT in_write_ctx.write_state='{"before":1}'::jsonb;
    write_state:=in_write_ctx.write_state;
    result:=in_result;
END $$;
UPDATE a_type_map SET before_write=ARRAY['event_ipr_before'], on_write=ARRAY['event_ipr_after'] WHERE type_name='ipr_day';
DO $$
DECLARE snapshot jsonb; x jsonb := '{"1":"hook","2":7,"-13":"2038-07-01T08:45:11Z"}'; req jsonb;
    catalog_inserts bigint;
BEGIN
    PERFORM set_config('test.ipr_hook','move',true);
    PERFORM pg_temp.ipr_call('ipr_day','write',jsonb_build_array(x,x || '{"-13":"2038-07-02"}'),'duplicate');
    catalog_inserts:=pg_stat_get_xact_tuples_inserted('pg_class'::regclass);
    PERFORM pg_temp.ipr_call('ipr_day','write',jsonb_build_array(x));
    ASSERT pg_stat_get_xact_tuples_inserted('pg_class'::regclass)=catalog_inserts,'Independent write created a relation';
    ASSERT EXISTS (SELECT FROM ipr_day WHERE item$='hook' AND period$='2038-07-03');
    ASSERT (SELECT count(*) FROM ipr_events)=2;
    ASSERT (SELECT originals->0->>'-13' FROM ipr_events WHERE stage='before')='2038-07-01T00:00:00.000Z';
    ASSERT (SELECT final_keys->0->>'-13' FROM ipr_events WHERE stage='after')='2038-07-03T00:00:00.000Z';
    PERFORM set_config('test.ipr_hook','',true);
    catalog_inserts:=pg_stat_get_xact_tuples_inserted('pg_class'::regclass);
    snapshot := pg_temp.ipr_call('ipr_day','create',jsonb_build_object('key',x-'2','expected',NULL,'candidate',x));
    ASSERT pg_stat_get_xact_tuples_inserted('pg_class'::regclass)=catalog_inserts,'Editor created a relation';
    PERFORM set_config('test.ipr_hook','move',true);
    req := jsonb_build_object('key',snapshot->'key','expected',snapshot->'expected','candidate','{"1":"edited"}'::jsonb);
    snapshot := pg_temp.ipr_call('ipr_day','update',req);
    ASSERT snapshot->'key'='{"1":"edited","-13":"2038-07-03T00:00:00.000Z"}';
    ASSERT (SELECT count(*) FROM ipr_events)=6;
    PERFORM set_config('test.ipr_hook','null',true);
    PERFORM pg_temp.ipr_call('ipr_day','write',jsonb_build_array(x),'null');
    PERFORM set_config('test.ipr_hook','recurse',true);
    PERFORM pg_temp.ipr_call('ipr_day','write',jsonb_build_array(x),'recursive');
    ASSERT NOT EXISTS (SELECT FROM ipr_day WHERE item$='recursive');
    ASSERT (SELECT count(*) FROM ipr_events)=6;
END $$;

-- More than a parser page. One operation and one key list per event.
DO $many$
DECLARE
    batch jsonb;
    stored jsonb;
    requested jsonb;
    canonical jsonb;
BEGIN
    PERFORM set_config('test.ipr_hook','',true);
    SELECT jsonb_agg(jsonb_build_object('1','item'||lpad(i::text,3,'0'),'2',i,
        '-13','2039-03-04T05:06:07Z') ORDER BY i DESC) INTO batch FROM generate_series(1,513) i;
    TRUNCATE pg_temp.ipr_events;
    PERFORM pg_temp.ipr_call('ipr_day','write',jsonb_set(batch,'{512}',batch->0),'duplicate');
    ASSERT NOT EXISTS(SELECT FROM ipr_events);
    ASSERT NOT EXISTS(SELECT FROM ipr_day WHERE period$='2039-03-04');
    stored:=pg_temp.ipr_call('ipr_day','write',batch);
    SELECT jsonb_agg((r.value-'2')||'{"-13":"2039-03-04T00:00:00.000Z"}' ORDER BY r.ordinality)
        INTO requested FROM jsonb_array_elements(batch) WITH ORDINALITY r;
    SELECT jsonb_agg(r.value-'2' ORDER BY r.ordinality) INTO canonical FROM jsonb_array_elements(stored) WITH ORDINALITY r;
    ASSERT jsonb_array_length(stored)=513 AND stored->0->>'1'='item001' AND stored->512->>'1'='item513';
    ASSERT (SELECT count(*) FROM ipr_events)=2;
    ASSERT (SELECT originals=requested FROM ipr_events WHERE stage='before');
    ASSERT (SELECT originals=requested AND final_keys=canonical FROM ipr_events WHERE stage='after');
    TRUNCATE pg_temp.ipr_events;
    PERFORM pg_temp.ipr_call('ipr_day','remove',requested);
    ASSERT (SELECT count(*) FROM ipr_events)=2;
    ASSERT (SELECT originals=requested AND final_keys='[]' FROM ipr_events WHERE stage='after');
    ASSERT NOT EXISTS(SELECT FROM ipr_day WHERE period$='2039-03-04');
END $many$;
ROLLBACK;
