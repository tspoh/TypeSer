-- Run on a disposable, published Warehouse demo template. All fixture DDL, movements and totals roll back.
\set ON_ERROR_STOP on
BEGIN;
DO $$ BEGIN IF current_database() <> 'register_auxiliary_verification' THEN RAISE EXCEPTION 'Expected register_auxiliary_verification'; END IF; END $$;
SET LOCAL search_path = demo_typeser, pg_temp;

-- Give the stock fixture a second resource. The newly added column also represents pre-existing SQL NULLs.
ALTER TABLE demo_sku_stock ADD COLUMN test_amount$ demo_stock_quantity;
ALTER TABLE demo_sku_stock$balance ADD COLUMN test_amount$ demo_stock_quantity;
INSERT INTO a_type_field_map
SELECT (jsonb_populate_record(f, jsonb_build_object('field_id','4','field_name','test_amount$','attnum',a.attnum))).*
FROM a_type_field_map f JOIN pg_attribute a ON a.attrelid=f.class_oid AND a.attname='test_amount$'
WHERE f.owner_name IN ('demo_sku_stock','demo_sku_stock$balance') AND f.field_name='quantity$';
DO $$ BEGIN IF (SELECT count(*) FROM a_type_field_map WHERE field_name='test_amount$')<>2 THEN RAISE EXCEPTION 'Missing synthetic resource'; END IF; END $$;

CREATE FUNCTION pg_temp.save_set(register_name text, doc uuid, mode text, entries jsonb) RETURNS void LANGUAGE plpgsql AS $$
DECLARE ctx a_ctx; result a_result; wire jsonb; reply jsonb; tid text;
BEGIN
    SELECT id INTO STRICT ctx.current_user_ref FROM a_auth_user WHERE dba AND email='1@localhost';
    ctx.real_user_ref:=ctx.current_user_ref; ctx.site:=a_runtime_site_ref(2::smallint);
    CALL a_set_user_context(ctx);
    SELECT id INTO STRICT tid FROM a_type_map WHERE type_name=register_name AND t_typ='t';
    SELECT coalesce(jsonb_agg(row_value ORDER BY n),'[]'::jsonb) INTO wire FROM (
        SELECT input.n, jsonb_object_agg(f.field_id, CASE
            WHEN f.field_name='recorder$' THEN to_jsonb(doc)
            WHEN input.row ? f.field_name THEN input.row->f.field_name
            WHEN f.field_name='rn$' THEN to_jsonb(input.n)
            WHEN f.field_name IN ('active$','is_debit$') THEN 'true'::jsonb
            ELSE 'null'::jsonb END) AS row_value
        FROM jsonb_array_elements(entries) WITH ORDINALITY AS input(row,n) JOIN a_type_field_map f ON f.owner_id=tid
        WHERE mode<>'delete' OR f.field_name IN ('recorder$','rn$') GROUP BY input.n
    ) records;
    result.failed:=false;
    CALL a_call_json_register_set(ctx,result,tid,mode,doc,wire,reply);
    IF result.failed THEN RAISE EXCEPTION '% %: %', register_name, mode, result.msg; END IF;
END $$;

CREATE FUNCTION pg_temp.stock(item uuid) RETURNS jsonb LANGUAGE sql AS $$
    SELECT coalesce(jsonb_object_agg(w.predefined_name$,jsonb_build_array(b.quantity$,b.test_amount$)),'{}'::jsonb)
    FROM demo_sku_stock$balance b JOIN demo_warehouse w ON w.ref$=b.warehouse$ WHERE b.sku$=item
$$;

DO $verify$
DECLARE
    item uuid := a_uuid_v7('0d7b'); oats uuid; north uuid; south uuid; actor uuid; work_sku uuid;
    a uuid:=a_uuid_v7('0d80'); b uuid:=a_uuid_v7('0d80'); doc_a uuid:=a_uuid_v7('0963'); doc_b uuid:=a_uuid_v7('0963');
    base jsonb; receipt jsonb; work jsonb; actual jsonb; original_tid tid; field record;
    aux_name text; register_id text; original_rows jsonb; fresh_rows jsonb; checked_projections integer:=0;
BEGIN
    -- Use a real SKU with no opening balance, including in installations with the portal walkthrough.
    INSERT INTO demo_sku SELECT (jsonb_populate_record(s, jsonb_build_object('ref$',item,
        'predefined_name$',NULL,'description$','Register auxiliary fixture','code$',2147483001))).*
    FROM demo_sku s WHERE s.predefined_name$='carton$';
    SELECT ref$ INTO STRICT oats FROM demo_sku WHERE predefined_name$='oats$';
    SELECT ref$ INTO STRICT north FROM demo_warehouse WHERE predefined_name$='north$';
    SELECT ref$ INTO STRICT south FROM demo_warehouse WHERE predefined_name$='south$';
    SELECT id INTO STRICT actor FROM a_auth_user WHERE dba AND email='1@localhost';
    SELECT ref$ INTO STRICT work_sku FROM demo_sku WHERE NOT is_group$ ORDER BY ref$ LIMIT 1;
    SELECT ctid INTO STRICT original_tid FROM demo_sku_stock$balance WHERE warehouse$=north AND sku$=oats;
    base:=jsonb_build_object('sku$',item,'warehouse$',north,'period$','2036-01-31 12:00:00');
    receipt:=base||'{"quantity$":10,"test_amount$":100}';
    PERFORM pg_temp.save_set('demo_sku_stock',a,'replace',jsonb_build_array(receipt));
    PERFORM pg_temp.save_set('demo_sku_stock',b,'replace',jsonb_build_array(base||'{"quantity$":4,"test_amount$":40,"is_debit$":false}'));
    IF pg_temp.stock(item)<>'{"north$":[6,60]}' THEN RAISE EXCEPTION 'Initial balance %',pg_temp.stock(item); END IF;
    receipt:=base||'{"quantity$":12,"test_amount$":120}';
    PERFORM pg_temp.save_set('demo_sku_stock',a,'replace',jsonb_build_array(receipt));
    IF pg_temp.stock(item)<>'{"north$":[8,80]}' THEN RAISE EXCEPTION 'Repost'; END IF;
    PERFORM pg_temp.save_set('demo_sku_stock',a,'replace',jsonb_build_array(receipt||jsonb_build_object('warehouse$',south)));
    IF pg_temp.stock(item)<>'{"north$":[-4,-40],"south$":[12,120]}' THEN RAISE EXCEPTION 'Old/new keys'; END IF;
    PERFORM pg_temp.save_set('demo_sku_stock',a,'replace',jsonb_build_array(base||'{"quantity$":4,"test_amount$":40}'));
    IF pg_temp.stock(item)<>'{}' THEN RAISE EXCEPTION 'Zero balance'; END IF;
    PERFORM pg_temp.save_set('demo_sku_stock',b,'replace','[]');
    IF pg_temp.stock(item)<>'{"north$":[4,40]}' THEN RAISE EXCEPTION 'Empty replacement'; END IF;
    PERFORM pg_temp.save_set('demo_sku_stock',a,'append',jsonb_build_array(base||'{"rn$":2,"quantity$":-4,"test_amount$":1}'));
    IF pg_temp.stock(item)<>'{"north$":[0,41]}' THEN RAISE EXCEPTION 'Mixed zero resource'; END IF;
    PERFORM pg_temp.save_set('demo_sku_stock',a,'delete','[{"rn$":2}]');
    IF pg_temp.stock(item)<>'{"north$":[4,40]}' THEN RAISE EXCEPTION 'Selective delete'; END IF;
    PERFORM pg_temp.save_set('demo_sku_stock',a,'replace',jsonb_build_array(receipt||'{"active$":false}'));
    IF pg_temp.stock(item)<>'{}' OR original_tid IS DISTINCT FROM
        (SELECT ctid FROM demo_sku_stock$balance WHERE warehouse$=north AND sku$=oats) THEN RAISE EXCEPTION 'Inactive or unrelated row rewritten'; END IF;
    PERFORM pg_temp.save_set('demo_sku_stock',a,'replace',jsonb_build_array(receipt||jsonb_build_object('sku$',oats,'test_amount$',0)));
    IF (pg_temp.stock(oats)->'north$'->1) IS DISTINCT FROM '0'::jsonb THEN RAISE EXCEPTION 'Actual zero resource'; END IF;
    PERFORM pg_temp.save_set('demo_sku_stock',a,'replace','[]');
    IF (pg_temp.stock(oats)->'north$'->1) IS DISTINCT FROM 'null'::jsonb THEN RAISE EXCEPTION 'SUM(all NULL)'; END IF;

    work:=jsonb_build_object('warehouse$',north,'author$',actor,'sku$',work_sku,'period$','2036-01-31 12:00:00','hours$',4);
    PERFORM pg_temp.save_set('demo_feat_time',doc_a,'replace',jsonb_build_array(work));
    PERFORM pg_temp.save_set('demo_feat_time',doc_b,'replace',jsonb_build_array(work||'{"period$":"2036-02-01 12:00:00","hours$":6}'));
    SELECT jsonb_agg(hours$ ORDER BY period$) INTO actual FROM demo_feat_time$turnover WHERE warehouse$=north AND author$=actor AND sku$=work_sku AND period$>='2036-01-01';
    IF actual IS DISTINCT FROM '[4,6]'::jsonb THEN RAISE EXCEPTION 'Monthly buckets %',actual; END IF;
    PERFORM pg_temp.save_set('demo_feat_time',doc_a,'replace',jsonb_build_array(work||'{"period$":"2036-02-01 12:00:00"}'));
    SELECT jsonb_agg(hours$ ORDER BY period$) INTO actual FROM demo_feat_time$turnover WHERE warehouse$=north AND author$=actor AND sku$=work_sku AND period$>='2036-01-01';
    IF actual IS DISTINCT FROM '[10]'::jsonb THEN RAISE EXCEPTION 'Moved month %',actual; END IF;
    PERFORM pg_temp.save_set('demo_feat_service_policy',doc_a,'replace',jsonb_build_array(work||'{"target$":12}'));
    PERFORM pg_temp.save_set('demo_feat_service_policy',doc_b,'replace',jsonb_build_array(work||'{"target$":20,"period$":"2036-02-01 12:00:00"}'));
    IF (SELECT target$ FROM demo_feat_service_policy$slice_first WHERE warehouse$=north AND author$=actor) IS DISTINCT FROM 12
       OR (SELECT target$ FROM demo_feat_service_policy$slice_last WHERE warehouse$=north AND author$=actor) IS DISTINCT FROM 20 THEN RAISE EXCEPTION 'Slice winners'; END IF;
    PERFORM pg_temp.save_set('demo_feat_service_policy',doc_b,'replace','[]');
    PERFORM pg_temp.save_set('demo_feat_time',doc_b,'replace','[]');
    IF (SELECT target$ FROM demo_feat_service_policy$slice_last WHERE warehouse$=north AND author$=actor) IS DISTINCT FROM 12
       OR (SELECT hours$ FROM demo_feat_time$turnover WHERE warehouse$=north AND author$=actor AND sku$=work_sku AND period$='2036-02-01') IS DISTINCT FROM 4 THEN RAISE EXCEPTION 'Replacement winner or turnover'; END IF;

    FOR aux_name IN SELECT unnest(ARRAY['demo_sku_stock','demo_feat_time','demo_feat_service_policy']) LOOP
        CREATE TEMP TABLE seen_aux ON COMMIT DROP AS
            SELECT t.type_name AS name, NULL::jsonb AS contents FROM a_type_map t JOIN a_type_map m ON right(t.id,4)=right(m.id,4)
            WHERE t.t_typ='t' AND left(t.id,1) IN ('3','4','5','6') AND m.type_name=aux_name AND m.t_typ='t';
        FOR field IN SELECT name FROM seen_aux LOOP
            EXECUTE format('SELECT jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t)) FROM %I t',field.name) INTO original_rows;
            UPDATE seen_aux SET contents=original_rows WHERE name=field.name;
        END LOOP;
        SELECT id INTO STRICT register_id FROM a_type_map WHERE t_typ='t' AND type_name=aux_name;
        CALL a_call_rebuild_register_auxiliary(register_id);
        FOR field IN SELECT * FROM seen_aux LOOP
            EXECUTE format('SELECT jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t)) FROM %I t',field.name) INTO fresh_rows;
            IF fresh_rows IS DISTINCT FROM field.contents THEN RAISE EXCEPTION 'Full rebuild differs for %',field.name; END IF;
            checked_projections:=checked_projections+1;
        END LOOP;
        DROP TABLE seen_aux;
    END LOOP;
    IF checked_projections<>4 THEN RAISE EXCEPTION 'Expected four register projections, checked %',checked_projections; END IF;
END $verify$;

-- A reference-only union has a SQL NULL default. An ordinary reference has a
-- typed empty UUID. Exercise both through each public query-plan builder.
DO $filters$
DECLARE
    fixture_table text; base_id text; output_id text; ordinary_field text; family text;
    input jsonb; plan record; binding jsonb; hits bigint; checked_plans integer:=0;
BEGIN
    FOREACH fixture_table IN ARRAY ARRAY['demo_sku_stock','demo_sku_stock$balance','demo_feat_time',
        'demo_feat_time$turnover','demo_feat_service_policy',
        'demo_feat_service_policy$slice_first','demo_feat_service_policy$slice_last'] LOOP
        EXECUTE format('ALTER TABLE %I ADD COLUMN test_owner$ demo_attachment_owner',fixture_table);
        INSERT INTO a_type_field_map
        SELECT (jsonb_populate_record(f, jsonb_build_object(
            'field_id','8','field_name','test_owner$','attnum',a.attnum,'field_type_id',t.id,
            'field_type_name',t.type_name,'field_type_t_typ',t.t_typ,'field_type_typ',t.typ))).*
        FROM a_type_map t, a_type_field_map f JOIN pg_attribute a ON a.attrelid=f.class_oid AND a.attname='test_owner$'
        WHERE f.owner_name=fixture_table AND f.field_name='warehouse$'
          AND t.type_name='demo_attachment_owner' AND t.t_typ='u';
    END LOOP;
    FOR family,base_id,output_id,ordinary_field IN
        SELECT t.typ,t.id,coalesce(aux.id,t.id),f.field_id FROM a_type_map t
        JOIN a_type_field_map f ON f.owner_id=t.id AND f.field_name='warehouse$'
        LEFT JOIN a_type_map aux ON aux.id=CASE t.typ WHEN 'md_accumulation_register' THEN '5'
            WHEN 'md_turnover_register' THEN '6' END||right(t.id,4)
        WHERE t.type_name IN ('demo_sku_stock','demo_feat_time','demo_feat_service_policy') AND left(t.id,1)='1'
    LOOP
        FOREACH input IN ARRAY ARRAY[jsonb_build_object('8',NULL),jsonb_build_object(ordinary_field,NULL)] LOOP
            CASE family
                WHEN 'md_accumulation_register' THEN SELECT * INTO plan FROM a_register_balance_relational_plan(output_id,NULL,NULL,true,input,NULL);
                WHEN 'md_turnover_register' THEN SELECT * INTO plan FROM a_register_turnovers_relational_plan(output_id,NULL,NULL,NULL,NULL,true,true,'month',input,NULL);
                ELSE SELECT * INTO plan FROM a_register_slice_relational_plan(base_id,'last',NULL,NULL,NULL,true,input,NULL);
            END CASE;
            IF input ? '8' THEN
                IF plan.out_bindings #> '{filter,8}' IS DISTINCT FROM 'null'::jsonb OR strpos(plan.out_sql,'source."test_owner$" IS NULL')=0 THEN
                    RAISE EXCEPTION 'Missing SQL NULL predicate for %',family;
                END IF;
                EXECUTE 'SELECT count(*) FROM ('||plan.out_sql||') observed' INTO hits USING NULL::uuid,plan.out_bindings;
                IF hits=0 THEN RAISE EXCEPTION 'SQL NULL filter lost existing rows for %',family; END IF;
            ELSE
                binding:=plan.out_bindings->'filter'->ordinary_field;
                IF jsonb_typeof(binding) IS DISTINCT FROM 'string' OR binding#>>'{}' !~ '^00000000-0000-0000-0000-00000000'
                        OR strpos(plan.out_sql,' = ((')=0 THEN RAISE EXCEPTION 'Lost typed reference default for %',family; END IF;
            END IF;
        END LOOP;
        checked_plans:=checked_plans+1;
    END LOOP;
    IF checked_plans<>3 THEN RAISE EXCEPTION 'Expected three query-plan builders, checked %',checked_plans; END IF;
END $filters$;
ROLLBACK;
