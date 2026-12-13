-- Run on a disposable, published Warehouse demo template. All fixture DDL, movements and totals roll back.
\set ON_ERROR_STOP on
BEGIN;
DO $$ BEGIN IF current_database() <> 'register_auxiliary_verification' THEN RAISE EXCEPTION 'Expected register_auxiliary_verification'; END IF; END $$;
SET LOCAL search_path = demo_typeser, pg_temp;

-- Give the stock fixture a second resource. The newly added column also represents pre-existing SQL NULLs.
ALTER TABLE demo_sku_stock ADD COLUMN test_amount$ demo_stock_quantity;
ALTER TABLE demo_sku_stock$balance ADD COLUMN test_amount$ demo_stock_quantity;
INSERT INTO a_type_field_map
SELECT (jsonb_populate_record(f, jsonb_build_object('field_id','94','field_name','test_amount$','attnum',a.attnum))).*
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
    pr_sfx text := (SELECT right(id, 4) FROM a_type_map WHERE type_name='demo_purchase_receipt' AND t_typ='t');
    a uuid:=a_uuid_v7(pr_sfx); b uuid:=a_uuid_v7(pr_sfx); doc_a uuid:=a_uuid_v7('0963'); doc_b uuid:=a_uuid_v7('0963');
    base jsonb; receipt jsonb; work jsonb; actual jsonb; original_tid tid; field record; balance_plan record;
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
    INSERT INTO demo_purchase_receipt SELECT (jsonb_populate_record(d.row, jsonb_build_object(
        'ref$', v.ref, 'code$', v.code, 'predefined_name$', NULL, 'posted$', false, 'is_deleted$', false, 'version$', 0))).*
    FROM (SELECT d AS row FROM demo_purchase_receipt d LIMIT 1) d
    CROSS JOIN (VALUES (a, 'RAUX-A'), (b, 'RAUX-B')) AS v(ref, code);
    INSERT INTO demo_feat_work_entry SELECT (jsonb_populate_record(w.row, jsonb_build_object(
        'ref$', v.ref, 'code$', v.code, 'posted$', false, 'version$', 0))).*
    FROM (SELECT w AS row FROM demo_feat_work_entry w LIMIT 1) w
    CROSS JOIN (VALUES (doc_a, 91001), (doc_b, 91002)) AS v(ref, code);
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
    IF pg_temp.stock(item)<>'{"north$":[0,0],"south$":[0,0]}' THEN RAISE EXCEPTION 'Zero balance %',pg_temp.stock(item); END IF;
    PERFORM pg_temp.save_set('demo_sku_stock',b,'replace','[]');
    IF pg_temp.stock(item)<>'{"north$":[4,40],"south$":[0,0]}' THEN RAISE EXCEPTION 'Empty replacement'; END IF;
    PERFORM pg_temp.save_set('demo_sku_stock',a,'append',jsonb_build_array(base||'{"rn$":2,"quantity$":-4,"test_amount$":1}'));
    IF pg_temp.stock(item)<>'{"north$":[0,41],"south$":[0,0]}' THEN RAISE EXCEPTION 'Mixed zero resource'; END IF;
    SELECT * INTO STRICT balance_plan FROM a_register_balance_relational_plan(
        (SELECT id FROM a_type_map WHERE type_name='demo_sku_stock$balance' AND t_typ='t'),NULL,NULL,false,'{}',NULL);
    EXECUTE 'SELECT jsonb_agg(jsonb_build_array((r.record_value).quantity$,(r.record_value).test_amount$))
        FROM ('||balance_plan.out_sql||') r WHERE (r.record_value).sku$=$3'
        INTO actual USING NULL::uuid,balance_plan.out_bindings,item;
    IF actual IS DISTINCT FROM '[[0,41]]'::jsonb THEN RAISE EXCEPTION 'Visible resources %',actual; END IF;
    PERFORM pg_temp.save_set('demo_sku_stock',a,'delete','[{"rn$":2}]');
    IF pg_temp.stock(item)<>'{"north$":[4,40],"south$":[0,0]}' THEN RAISE EXCEPTION 'Selective delete'; END IF;
    PERFORM pg_temp.save_set('demo_sku_stock',a,'replace',jsonb_build_array(receipt||'{"active$":false}'));
    IF pg_temp.stock(item)<>'{"north$":[0,0],"south$":[0,0]}' OR original_tid IS DISTINCT FROM
        (SELECT ctid FROM demo_sku_stock$balance WHERE warehouse$=north AND sku$=oats) THEN RAISE EXCEPTION 'Inactive or unrelated row rewritten'; END IF;
    PERFORM pg_temp.save_set('demo_sku_stock',a,'replace',jsonb_build_array(receipt||jsonb_build_object('sku$',oats,'test_amount$',0)));
    IF (pg_temp.stock(oats)->'north$'->1) IS DISTINCT FROM '0'::jsonb THEN RAISE EXCEPTION 'Actual zero resource'; END IF;
    PERFORM pg_temp.save_set('demo_sku_stock',a,'replace','[]');
    IF (pg_temp.stock(oats)->'north$'->1) IS DISTINCT FROM 'null'::jsonb THEN RAISE EXCEPTION 'SUM(all NULL)'; END IF;

    -- Calendar totals must preserve both zero and SUM(all NULL) on the
    -- same key. A later movement cannot affect a previous opening.
    SELECT id INTO STRICT register_id FROM a_type_map WHERE type_name='demo_sku_stock' AND t_typ='t';
    PERFORM pg_temp.save_set('demo_sku_stock',a,'replace',jsonb_build_array(base||'{"quantity$":5}'));
    -- A new write applies the numeric default. Reproduce a row that predated
    -- the added resource, then rebuild from that physical source.
    UPDATE demo_sku_stock SET test_amount$=NULL WHERE recorder$=a;
    CALL a_set_register_balance_totals(register_id,'2036-02-15','2036-01-01');
    IF EXISTS (SELECT FROM demo_sku_stock$balance WHERE sku$=item AND warehouse$=south) THEN
        RAISE EXCEPTION 'Recalculation retained a cancelled key';
    END IF;
    PERFORM pg_temp.save_set('demo_sku_stock',b,'replace',jsonb_build_array(
        base||'{"period$":"2036-02-01","quantity$":3,"test_amount$":0}'));
    SELECT jsonb_agg(jsonb_build_array(quantity$,test_amount$) ORDER BY period$) INTO actual
      FROM demo_sku_stock$balance WHERE warehouse$=north AND sku$=item;
    IF actual IS DISTINCT FROM '[[5,null],[8,0],[8,0]]'::jsonb THEN RAISE EXCEPTION 'Monthly resources %',actual; END IF;
    PERFORM pg_temp.save_set('demo_sku_stock',b,'replace',jsonb_build_array(base||'{"quantity$":3,"test_amount$":0}'));
    SELECT jsonb_agg(jsonb_build_array(quantity$,test_amount$) ORDER BY period$) INTO actual
      FROM demo_sku_stock$balance WHERE warehouse$=north AND sku$=item;
    IF actual IS DISTINCT FROM '[[8,0],[8,0],[8,0]]'::jsonb THEN RAISE EXCEPTION 'Backdated resources %',actual; END IF;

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
    SELECT id INTO STRICT register_id FROM a_type_map WHERE type_name='demo_sku_stock' AND t_typ='t';
    CALL a_set_register_balance_totals(register_id,NULL);
    PERFORM pg_temp.save_set('demo_sku_stock',a,'replace','[]');
    PERFORM pg_temp.save_set('demo_sku_stock',b,'replace','[]');
END $verify$;

-- A reference-only union has a SQL NULL default. An ordinary reference has a
-- typed empty UUID. Exercise both through each public query-plan builder using
-- distinguishing north$, south$, and NULL/non-NULL test_owner$ data without
-- depending on SQL whitespace or table alias formatting.
DO $filters$
DECLARE
    fixture_table text; base_id text; output_id text; ordinary_field text; family text;
    plan record; binding jsonb;
    hits bigint; match_wh bigint; match_null bigint;
    total_hits bigint; total_north bigint; total_south bigint; total_null bigint;
    north_ref uuid; south_ref uuid; actor_ref uuid; work_sku uuid;
    doc_s uuid := a_uuid_v7((SELECT right(id, 4) FROM a_type_map WHERE type_name='demo_purchase_receipt' AND t_typ='t')); work_s uuid := a_uuid_v7('0963');
    wh_sfx text; expected_empty_wh text;
    checked_plans integer := 0;
BEGIN
    SELECT ref$ INTO STRICT north_ref FROM demo_warehouse WHERE predefined_name$='north$';
    SELECT ref$ INTO STRICT south_ref FROM demo_warehouse WHERE predefined_name$='south$';
    SELECT right(id, 4) INTO STRICT wh_sfx FROM a_type_map WHERE type_name='demo_warehouse' AND t_typ='t';
    expected_empty_wh := '00000000-0000-0000-0000-00000000' || wh_sfx;
    SELECT id INTO STRICT actor_ref FROM a_auth_user WHERE dba AND email='1@localhost';
    SELECT ref$ INTO STRICT work_sku FROM demo_sku WHERE NOT is_group$ ORDER BY ref$ LIMIT 1;

    -- Ensure all three register families have active rows for both north$ and south$.
    INSERT INTO demo_purchase_receipt SELECT (jsonb_populate_record(d.row, jsonb_build_object(
        'ref$', doc_s, 'code$', 'RAUX-S', 'predefined_name$', NULL, 'posted$', false, 'is_deleted$', false, 'version$', 0))).*
    FROM (SELECT d AS row FROM demo_purchase_receipt d LIMIT 1) d;
    INSERT INTO demo_feat_work_entry SELECT (jsonb_populate_record(w.row, jsonb_build_object(
        'ref$', work_s, 'code$', 91003, 'posted$', false, 'version$', 0))).*
    FROM (SELECT w AS row FROM demo_feat_work_entry w LIMIT 1) w;
    PERFORM pg_temp.save_set('demo_sku_stock', doc_s, 'replace', jsonb_build_array(
        jsonb_build_object('sku$', work_sku, 'warehouse$', south_ref, 'period$', '2036-03-01 12:00:00', 'quantity$', 5, 'test_amount$', 50)));
    PERFORM pg_temp.save_set('demo_feat_time', work_s, 'replace', jsonb_build_array(
        jsonb_build_object('warehouse$', south_ref, 'author$', actor_ref, 'sku$', work_sku, 'period$', '2036-03-01 12:00:00', 'hours$', 3)));
    PERFORM pg_temp.save_set('demo_feat_service_policy', work_s, 'replace', jsonb_build_array(
        jsonb_build_object('warehouse$', south_ref, 'author$', actor_ref, 'period$', '2036-03-01 12:00:00', 'target$', 15)));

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
        -- Populate non-NULL test_owner$ (valid demo_attachment_owner member) on south$ rows while leaving north$ rows SQL NULL.
        EXECUTE format('UPDATE %I SET test_owner$ = $2 WHERE warehouse$ = $1', fixture_table) USING south_ref, work_sku;
    END LOOP;

    FOR family,base_id,output_id,ordinary_field IN
        SELECT t.typ,t.id,coalesce(aux.id,t.id),f.field_id FROM a_type_map t
        JOIN a_type_field_map f ON f.owner_id=t.id AND f.field_name='warehouse$'
        LEFT JOIN a_type_map aux ON aux.id=CASE t.typ WHEN 'md_accumulation_register' THEN '5'
            WHEN 'md_turnover_register' THEN '6' END||right(t.id,4)
        WHERE t.type_name IN ('demo_sku_stock','demo_feat_time','demo_feat_service_policy') AND left(t.id,1)='1'
    LOOP
        -- Baseline unfiltered plan must expose both north$ (test_owner$ IS NULL) and south$ (test_owner$ IS NOT NULL).
        CASE family
            WHEN 'md_accumulation_register' THEN SELECT * INTO plan FROM a_register_balance_relational_plan(output_id,NULL,NULL,true,'{}'::jsonb,NULL);
            WHEN 'md_turnover_register' THEN SELECT * INTO plan FROM a_register_turnovers_relational_plan(output_id,NULL,NULL,NULL,NULL,true,true,'month','{}'::jsonb,NULL);
            ELSE SELECT * INTO plan FROM a_register_slice_relational_plan(base_id,'last',NULL,NULL,NULL,true,'{}'::jsonb,NULL);
        END CASE;
        EXECUTE 'SELECT count(*), count(*) FILTER (WHERE (observed.record_value)."warehouse$" = $3), count(*) FILTER (WHERE (observed.record_value)."warehouse$" = $4), count(*) FILTER (WHERE (observed.record_value)."test_owner$" IS NULL) FROM (' || plan.out_sql || ') observed'
            INTO total_hits, total_north, total_south, total_null
            USING NULL::uuid, plan.out_bindings, north_ref, south_ref;
        IF total_north <= 0 OR total_south <= 0 OR total_null <= 0 OR total_null >= total_hits THEN
            RAISE EXCEPTION 'Unfiltered baseline for % lacks distinguishing rows (total=%, north=%, south=%, null_owner=%)',
                family, total_hits, total_north, total_south, total_null;
        END IF;

        -- 1. Reference-only union filter with NULL must bind JSON null and return strictly the SQL NULL rows.
        CASE family
            WHEN 'md_accumulation_register' THEN SELECT * INTO plan FROM a_register_balance_relational_plan(output_id,NULL,NULL,true,jsonb_build_object('8',NULL),NULL);
            WHEN 'md_turnover_register' THEN SELECT * INTO plan FROM a_register_turnovers_relational_plan(output_id,NULL,NULL,NULL,NULL,true,true,'month',jsonb_build_object('8',NULL),NULL);
            ELSE SELECT * INTO plan FROM a_register_slice_relational_plan(base_id,'last',NULL,NULL,NULL,true,jsonb_build_object('8',NULL),NULL);
        END CASE;
        IF plan.out_bindings #> '{filter,8}' IS DISTINCT FROM 'null'::jsonb THEN
            RAISE EXCEPTION 'Missing SQL NULL binding for %', family;
        END IF;
        EXECUTE 'SELECT count(*), count(*) FILTER (WHERE (observed.record_value)."test_owner$" IS NULL) FROM (' || plan.out_sql || ') observed'
            INTO hits, match_null USING NULL::uuid, plan.out_bindings;
        IF hits <> total_null OR match_null <> hits OR hits >= total_hits THEN
            RAISE EXCEPTION 'SQL NULL union filter mismatch for % (hits=%, match_null=%, expected=%, total=%)',
                family, hits, match_null, total_null, total_hits;
        END IF;

        -- 2. Ordinary reference filter with NULL must bind the exact typed empty warehouse UUID and return 0 rows.
        CASE family
            WHEN 'md_accumulation_register' THEN SELECT * INTO plan FROM a_register_balance_relational_plan(output_id,NULL,NULL,true,jsonb_build_object(ordinary_field,NULL),NULL);
            WHEN 'md_turnover_register' THEN SELECT * INTO plan FROM a_register_turnovers_relational_plan(output_id,NULL,NULL,NULL,NULL,true,true,'month',jsonb_build_object(ordinary_field,NULL),NULL);
            ELSE SELECT * INTO plan FROM a_register_slice_relational_plan(base_id,'last',NULL,NULL,NULL,true,jsonb_build_object(ordinary_field,NULL),NULL);
        END CASE;
        binding := plan.out_bindings->'filter'->ordinary_field;
        IF jsonb_typeof(binding) IS DISTINCT FROM 'string' OR binding#>>'{}' IS DISTINCT FROM expected_empty_wh THEN
            RAISE EXCEPTION 'Lost typed reference default for % (binding=%, expected=%)', family, binding, expected_empty_wh;
        END IF;
        EXECUTE 'SELECT count(*) FROM (' || plan.out_sql || ') observed' INTO hits USING NULL::uuid, plan.out_bindings;
        IF hits <> 0 THEN
            RAISE EXCEPTION 'Empty typed reference filter unexpectedly matched % rows for %', hits, family;
        END IF;

        -- 3. Concrete warehouse filter for north$ must return strictly the north$ rows and exclude south$.
        CASE family
            WHEN 'md_accumulation_register' THEN SELECT * INTO plan FROM a_register_balance_relational_plan(output_id,NULL,NULL,true,jsonb_build_object(ordinary_field,north_ref),NULL);
            WHEN 'md_turnover_register' THEN SELECT * INTO plan FROM a_register_turnovers_relational_plan(output_id,NULL,NULL,NULL,NULL,true,true,'month',jsonb_build_object(ordinary_field,north_ref),NULL);
            ELSE SELECT * INTO plan FROM a_register_slice_relational_plan(base_id,'last',NULL,NULL,NULL,true,jsonb_build_object(ordinary_field,north_ref),NULL);
        END CASE;
        binding := plan.out_bindings->'filter'->ordinary_field;
        IF binding#>>'{}' IS DISTINCT FROM north_ref::text THEN
            RAISE EXCEPTION 'Lost north$ filter binding for %', family;
        END IF;
        EXECUTE 'SELECT count(*), count(*) FILTER (WHERE (observed.record_value)."warehouse$" = $3) FROM (' || plan.out_sql || ') observed'
            INTO hits, match_wh USING NULL::uuid, plan.out_bindings, north_ref;
        IF hits <> total_north OR match_wh <> hits OR hits >= total_hits THEN
            RAISE EXCEPTION 'Concrete north$ filter mismatch for % (hits=%, match_wh=%, expected=%, total=%)',
                family, hits, match_wh, total_north, total_hits;
        END IF;

        -- 4. Concrete warehouse filter for south$ must return strictly the south$ rows and exclude north$.
        CASE family
            WHEN 'md_accumulation_register' THEN SELECT * INTO plan FROM a_register_balance_relational_plan(output_id,NULL,NULL,true,jsonb_build_object(ordinary_field,south_ref),NULL);
            WHEN 'md_turnover_register' THEN SELECT * INTO plan FROM a_register_turnovers_relational_plan(output_id,NULL,NULL,NULL,NULL,true,true,'month',jsonb_build_object(ordinary_field,south_ref),NULL);
            ELSE SELECT * INTO plan FROM a_register_slice_relational_plan(base_id,'last',NULL,NULL,NULL,true,jsonb_build_object(ordinary_field,south_ref),NULL);
        END CASE;
        binding := plan.out_bindings->'filter'->ordinary_field;
        IF binding#>>'{}' IS DISTINCT FROM south_ref::text THEN
            RAISE EXCEPTION 'Lost south$ filter binding for %', family;
        END IF;
        EXECUTE 'SELECT count(*), count(*) FILTER (WHERE (observed.record_value)."warehouse$" = $3) FROM (' || plan.out_sql || ') observed'
            INTO hits, match_wh USING NULL::uuid, plan.out_bindings, south_ref;
        IF hits <> total_south OR match_wh <> hits OR hits >= total_hits THEN
            RAISE EXCEPTION 'Concrete south$ filter mismatch for % (hits=%, match_wh=%, expected=%, total=%)',
                family, hits, match_wh, total_south, total_hits;
        END IF;

        checked_plans := checked_plans + 1;
    END LOOP;
    IF checked_plans <> 3 THEN RAISE EXCEPTION 'Expected three query-plan builders, checked %', checked_plans; END IF;
END $filters$;
ROLLBACK;
