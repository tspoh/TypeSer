-- Publish a disposable demo_typeser with install-independent-periodic-registers.mjs and install-hierarchy.mjs applied.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL search_path=demo_typeser,pg_catalog;
CREATE POLICY rev_balance_no_read_predicate ON demo_sku_stock FOR ALL TO r1_runtime WITH CHECK (true);
DO $test$
BEGIN
    ASSERT NOT a_register_balance_policy_projectable('demo_sku_stock'::regclass);
    CALL a_call_conf_publish_balance_policies();
    ASSERT NOT a_register_balance_totals_eligible('demo_sku_stock'::regclass,'demo_sku_stock$balance'::regclass);
    ASSERT NOT EXISTS (SELECT FROM pg_policy WHERE polrelid='demo_sku_stock$balance'::regclass AND polname LIKE 'a_balance_rls_%');
END $test$;
ROLLBACK;

BEGIN;
SET LOCAL search_path=demo_typeser,pg_catalog;
DO $test$
DECLARE
    tbl text; direction text; plan text; marker oid;
BEGIN
    FOREACH tbl IN ARRAY ARRAY['ipr_day','ipr_day_clock'] LOOP
        FOREACH direction IN ARRAY ARRAY['first','last'] LOOP
            marker := to_regclass(format('%I',tbl||'$slice_'||direction));
            ASSERT marker IS NOT NULL;
            ASSERT a_register_balance_totals_eligible(tbl::regclass,marker), tbl||' slice policy equivalence';
            SELECT out_sql INTO STRICT plan FROM a_register_slice_relational_plan(
                (SELECT id FROM a_type_map WHERE type_name=tbl AND t_typ='t'),direction,NULL,NULL,NULL,true,'{}',NULL);
            ASSERT position(tbl||'$slice_'||direction IN plan)>0,plan;
        END LOOP;
    END LOOP;
END $test$;
ROLLBACK;

BEGIN;
SET LOCAL search_path=demo_typeser,pg_temp;
SET LOCAL typeser.environment='dev';
-- The clock fixture otherwise denies all ordinary reads/writes.
CREATE POLICY rev_clock_editor ON ipr_day_clock TO r1_runtime USING (true) WITH CHECK (true);
DO $refs$
DECLARE
    ctx a_ctx; res a_result; reply jsonb; target uuid; replacement uuid;
    tbl text; owner_type a_type_map; loc jsonb; matches integer; pair text;
BEGIN
    SELECT id INTO STRICT ctx.current_user_ref FROM a_auth_user WHERE dba AND email='1@localhost';
    ctx.real_user_ref:=ctx.current_user_ref; ctx.site:=a_runtime_site_ref(2::smallint); res.failed:=false;
    CALL a_set_user_context(ctx);
    SELECT min(ref$::text)::uuid,max(ref$::text)::uuid INTO target,replacement FROM demo_warehouse WHERE NOT is_group$;
    ASSERT target<>replacement;
    FOREACH tbl IN ARRAY ARRAY['ipr_day','ipr_day_clock'] LOOP
        SELECT * INTO STRICT owner_type FROM a_type_map WHERE type_name=tbl AND t_typ='t';
        EXECUTE format('ALTER TABLE %I ADD "link$" "demo_warehouse$_ref"',tbl);
        INSERT INTO a_type_field_map(owner_t_typ,owner_typ,owner_id,owner_name,field_typ,field_id,field_name,
            field_type_id,field_type_t_typ,field_type_typ,field_type_name,pg_object_kind,type_oid,class_oid,attnum)
        SELECT owner_type.t_typ,owner_type.typ,owner_type.id,tbl,'i','901','link$',v.id,v.t_typ,v.typ,v.type_name,
            owner_type.pg_object_kind,owner_type.type_oid,owner_type.class_oid,a.attnum FROM a_type_map v,pg_attribute a
        WHERE v.type_name='demo_warehouse$_ref' AND a.attrelid=owner_type.class_oid AND a.attname='link$';
        EXECUTE format('INSERT INTO %I("period$","price$","link$"%s) SELECT d,10,$1%s FROM generate_series(date ''2041-02-03'',date ''2041-02-04'',interval ''1 day'') d',
            tbl,CASE tbl WHEN 'ipr_day' THEN ',"item$"' ELSE '' END,CASE tbl WHEN 'ipr_day' THEN ',''review-ref''' ELSE '' END) USING target;
        SELECT count(*) INTO matches FROM a_find_references(ARRAY[target],ctx.site) h WHERE h.source_type_id=owner_type.id;
        ASSERT matches=2,tbl||' references over two periods';
        SELECT to_jsonb(h) INTO STRICT loc FROM a_find_references(ARRAY[target],ctx.site) h
         WHERE h.source_type_id=owner_type.id AND (h.source_key->>'period$')::date=date '2041-02-03';
        CALL a_call_reference_edit(ctx,res,jsonb_build_object('action','replace','target',target,'replacement',replacement,'hit',loc),reply);
        ASSERT NOT res.failed,res.msg::text;
        EXECUTE format('SELECT string_agg("link$"::text,'','' ORDER BY "period$") FROM %I WHERE "period$"::date BETWEEN date ''2041-02-03'' AND date ''2041-02-04''',tbl) INTO pair;
        ASSERT pair=replacement::text||','||target::text,tbl||' replaces only selected period';
    END LOOP;
END $refs$;
ROLLBACK;

-- Numeric dimensions use the same key for filtering and replacement.
BEGIN;
SET LOCAL search_path=demo_typeser,pg_temp;
SET LOCAL typeser.environment='dev';
CREATE TABLE numeric_set_test(units$ sys_integer NOT NULL, ratio$ demo_stock_quantity NOT NULL, price$ sys_integer,
    PRIMARY KEY(units$,ratio$));
ALTER TABLE numeric_set_test ENABLE ROW LEVEL SECURITY;
CREATE POLICY fixture_numeric_set ON numeric_set_test FOR ALL TO r1_runtime USING(true) WITH CHECK(true);
GRANT SELECT,INSERT,UPDATE,DELETE ON numeric_set_test TO r1_runtime;
INSERT INTO a_type_map(t_typ,typ,id,type_name,pg_object_kind,type_oid,class_oid,sites,register_periodicity)
SELECT 't','md_independent_info_register','13aa0','numeric_set_test','table','numeric_set_test'::regtype,'numeric_set_test'::regclass,
    sites,NULL FROM a_type_map WHERE type_name='ipr_day';
INSERT INTO a_type_field_map(owner_t_typ,owner_typ,owner_id,owner_name,field_typ,field_id,field_name,field_type_id,
    field_type_t_typ,field_type_typ,field_type_name,pg_object_kind,type_oid,class_oid,attnum)
SELECT 't','md_independent_info_register','13aa0','numeric_set_test',f.role::a_attr_typ,f.code,a.attname,
    t.id,t.t_typ,t.typ,t.type_name,'table','numeric_set_test'::regtype,'numeric_set_test'::regclass,a.attnum
FROM (VALUES('1','units$','d','sys_integer'),('2','ratio$','d','demo_stock_quantity'),('3','price$','i','sys_integer')) f(code,name,role,datatype)
JOIN a_type_map t ON t.type_name=f.datatype JOIN pg_attribute a ON a.attrelid='numeric_set_test'::regclass AND a.attname=f.name;
DO $numeric_set$
DECLARE ctx a_ctx; res a_result; reply jsonb;
BEGIN
    SELECT id INTO STRICT ctx.current_user_ref FROM a_auth_user WHERE email='1@localhost' AND dba;
    ctx.real_user_ref:=ctx.current_user_ref;ctx.site:=a_runtime_site_ref(2::smallint);CALL a_set_user_context(ctx);
    res.failed:=false;
    CALL a_call_info_register_set(ctx,res,'13aa0','{"operation":"write_set","filter":{"1":10,"2":1.25},"replace":true,"expected":null,"rows":[{"1":10,"2":1.250,"3":7}]}',reply);
    ASSERT NOT res.failed AND (SELECT price$=7 FROM numeric_set_test WHERE units$=10 AND ratio$=1.25),res.msg::text;
    CALL a_call_info_register_set(ctx,res,'13aa0','{"operation":"write_set","filter":{"2":"1.2500"},"replace":true,"expected":null,"rows":[{"1":10,"2":1.25,"3":9}]}',reply);
    ASSERT NOT res.failed AND (SELECT price$=9 FROM numeric_set_test WHERE units$=10 AND ratio$=1.25),res.msg::text;
    CALL a_call_info_register_set(ctx,res,'13aa0','{"operation":"read_set","filter":{"2":"1.2500"}}',reply);
    ASSERT NOT res.failed AND jsonb_array_length(reply->'rows')=1 AND (reply#>>'{rows,0,3}')::int=9,reply::text;
    BEGIN
        PERFORM a_info_register_editor_key('13aa0','{"2":"1.2500"}');
        ASSERT false,'A partial filter must not be accepted as a row key';
    EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM='Register operation requires one complete dimension key',SQLERRM; END;
END $numeric_set$;
ROLLBACK;

-- A stale set and a failure after its first write leave all records unchanged.
BEGIN;
SET LOCAL search_path=demo_typeser,pg_catalog;
SET LOCAL typeser.environment='dev';
DO $sets$
DECLARE
    ctx a_ctx; res a_result; reply jsonb; snapshot jsonb; reg text; rows jsonb; scope jsonb := '{"1":"set-review"}';
BEGIN
    SELECT id INTO STRICT ctx.current_user_ref FROM a_auth_user WHERE dba AND email='1@localhost';
    ctx.real_user_ref:=ctx.current_user_ref; ctx.site:=a_runtime_site_ref(2::smallint); res.failed:=false;
    CALL a_set_user_context(ctx);
    SELECT id INTO STRICT reg FROM a_type_map WHERE type_name='ipr_day' AND t_typ='t';
    rows := jsonb_build_array(scope||'{"-13":"2039-01-01","2":12}'::jsonb,scope||'{"-13":"2039-01-02","2":19}'::jsonb);
    CALL a_call_info_register_set(ctx,res,reg,jsonb_build_object('operation','write_set','rows',rows,'filter',scope,'replace',true,'expected',null),reply);
    ASSERT NOT res.failed,res.msg::text; ASSERT jsonb_array_length(reply->'rows')=2;
    snapshot := reply;
    CALL a_call_info_register_set(ctx,res,reg,jsonb_build_object('operation','read_set','filter',scope),reply);
    ASSERT NOT res.failed AND reply=snapshot,'Dimension-only read must match both periods';
    CALL a_call_info_register_set(ctx,res,reg,jsonb_build_object('operation','read_set','filter',scope||'{"-13":"2039-01-02T15:00:00Z"}'),reply);
    ASSERT NOT res.failed AND jsonb_array_length(reply->'rows')=1 AND (reply#>>'{rows,0,2}')::numeric=19,reply::text;
    CALL a_call_info_register_set(ctx,res,reg,'{"operation":"read_set","filter":{}}',reply);
    ASSERT NOT res.failed AND reply->'rows' @> (snapshot->'rows'),'Unfiltered set omitted matching records';
    rows := jsonb_build_array((rows->0)||'{"2":21}'::jsonb,(rows->1)||'{"1":"wrong-scope"}'::jsonb);
    CALL a_call_info_register_set(ctx,res,reg,jsonb_build_object('operation','write_set','rows',rows,'filter',scope,'replace',true,'expected',snapshot->'expected'),reply);
    ASSERT res.failed AND reply IS NULL AND a_message_wire('e','Register row is outside the record set filter')=ANY(res.msg),res.msg::text;
    res:=NULL; res.failed:=false;
    CALL a_call_info_register_set(ctx,res,reg,jsonb_build_object('operation','read_set','filter',scope),reply);
    ASSERT NOT res.failed AND reply=snapshot,'Partial register writes survived a failed batch';
    CALL a_call_info_register_set(ctx,res,reg,jsonb_build_object('operation','write_set','rows',jsonb_build_array(snapshot->'rows'->0),'filter',scope,'replace',true,'expected',snapshot->'expected'),reply);
    ASSERT NOT res.failed,res.msg::text; ASSERT jsonb_array_length(reply->'rows')=1;
    CALL a_call_info_register_set(ctx,res,reg,jsonb_build_object('operation','write_set','rows','[]'::jsonb,'filter',scope,'replace',true,'expected',snapshot->'expected'),reply);
    ASSERT res.failed AND reply IS NULL AND a_message_wire('e','Register record set changed. Reload before writing.')=ANY(res.msg),res.msg::text;
    res:=NULL; res.failed:=false;
    CALL a_call_info_register_set(ctx,res,reg,jsonb_build_object('operation','read_set','filter',scope),reply);
    ASSERT NOT res.failed AND reply->'rows'=jsonb_build_array(snapshot->'rows'->0),'Stale replacement removed the remaining row';
END $sets$;
ROLLBACK;

BEGIN;
SET LOCAL search_path=demo_typeser,pg_temp;
SET LOCAL typeser.environment='dev';
\ir hierarchy-fixture.sql
DO $stock$
DECLARE
    actor a_ctx := pg_temp.hch_actor(); res a_result; request demo_stock_balance_input; data demo_stock_balance_result;
    first_date timestamp; item uuid; quantity numeric; planned numeric;
    print_request demo_print_request; printed demo_print_batch;
BEGIN
    res.failed:=false;
    SELECT warehouse$,sku$,min(period$) INTO STRICT request.warehouse$,item,first_date FROM demo_sku_stock
        WHERE active$ GROUP BY warehouse$,sku$ ORDER BY min(period$),warehouse$,sku$ LIMIT 1;
    SELECT sum(CASE WHEN is_debit$ THEN quantity$ ELSE -quantity$ END) INTO quantity FROM demo_sku_stock
        WHERE active$ AND warehouse$=request.warehouse$ AND sku$=item AND period$=first_date;
    ASSERT quantity<>0;
    request.as_of$:=first_date-interval '1 second';
    CALL event_demo_stock_balance(actor,request,res,data);
    SELECT r.quantity$ INTO STRICT planned FROM unnest(data.rows$) r WHERE r.sku$=item;
    ASSERT planned=0,'Future movement included in inventory plan';
    request.as_of$:=first_date;
    CALL event_demo_stock_balance(actor,request,res,data);
    SELECT r.quantity$ INTO STRICT planned FROM unnest(data.rows$) r WHERE r.sku$=item;
    ASSERT planned=quantity,'Exact inventory date must be inclusive';
    -- The first movement can be a receipt. A saved audit requires its own typed reference.
    SELECT a.ref$,s.warehouse$,s.sku$,s.period$ INTO STRICT request.audit$,request.warehouse$,item,first_date
    FROM demo_sku_stock s JOIN demo_warehouse_audit a ON a.ref$::uuid=s.recorder$::uuid
    WHERE s.active$ AND a.posted$ AND s.quantity$<>0
    ORDER BY s.period$,a.ref$,s.rn$ LIMIT 1;
    request.as_of$:=first_date;
    SELECT coalesce(sum(CASE WHEN is_debit$ THEN quantity$ ELSE -quantity$ END),0) INTO quantity
    FROM demo_sku_stock WHERE active$ AND warehouse$=request.warehouse$ AND sku$=item
        AND (period$,recorder$::uuid)<(first_date,request.audit$::uuid);
    CALL event_demo_stock_balance(actor,request,res,data);
    ASSERT NOT res.failed,res.msg::text;
    SELECT r.quantity$ INTO STRICT planned FROM unnest(data.rows$) r WHERE r.sku$=item;
    ASSERT planned=quantity,'The saved audit must use the balance just before its recorder';
    SELECT ARRAY[d.ref$::demo_warehouse_document_ref] INTO STRICT print_request.documents$ FROM demo_purchase_receipt d WHERE cardinality(d.lines$)>0 LIMIT 1;
    CALL event_demo_stock_print(actor,print_request,res,printed);
    ASSERT NOT res.failed AND cardinality(printed.documents$)=1;
    CREATE POLICY rev_visible_print_units ON demo_uom AS RESTRICTIVE FOR SELECT TO r1_runtime USING (description$='No fixture unit');
    CALL event_demo_stock_print(actor,print_request,res,printed);
    ASSERT res.failed AND cardinality(printed.documents$)=0;
    res.failed:=false; res.msg:=NULL;
    CREATE POLICY rev_visible_stock_warehouses ON demo_warehouse AS RESTRICTIVE FOR SELECT TO r1_runtime USING (description$='No fixture warehouse');
    CALL event_demo_stock_balance(actor,request,res,data);
    ASSERT res.failed AND res.msg::text LIKE '%Select a warehouse%',res.msg::text;
END $stock$;
ROLLBACK;

BEGIN;
SET LOCAL search_path=demo_typeser,pg_temp;
SET LOCAL typeser.environment='dev';
\ir hierarchy-fixture.sql
DO $blob$
DECLARE parent jsonb; leaf jsonb; candidate hch_catalog; removed boolean; ctx a_ctx:=pg_temp.hch_actor(); res a_result;
    revision integer; payload bytea;
BEGIN
    ASSERT (SELECT cardinality(before_write)=0 FROM a_type_map WHERE id='1396c');
    ALTER TABLE hch_catalog ADD "review_file$" demo_attachment_file;
    INSERT INTO a_type_field_map(owner_t_typ,owner_typ,owner_id,owner_name,field_typ,field_id,field_name,field_type_id,
        field_type_t_typ,field_type_typ,field_type_name,pg_object_kind,type_oid,class_oid,attnum,use_for)
    SELECT t.t_typ,t.typ,t.id,t.type_name,'a','902','review_file$',m.id,m.t_typ,m.typ,m.type_name,
        t.pg_object_kind,t.type_oid,t.class_oid,a.attnum,'for_item' FROM a_type_map t,a_type_map m,pg_attribute a
    WHERE t.id='1396c' AND m.type_name='demo_attachment_file' AND a.attrelid=t.class_oid AND a.attname='review_file$';
    parent:=pg_temp.hch_save('{"-2":"Review folder","-7":true}');
    leaf:=pg_temp.hch_save(jsonb_build_object('-2','Review child','-6',parent->'-1'));
    CREATE TEMP TABLE a_blob_upload(field_id integer PRIMARY KEY,mime uuid,clear boolean NOT NULL,data bytea,candidate_rel regclass) ON COMMIT DROP;
    INSERT INTO a_blob_upload VALUES(902,NULL,false,'sample'::bytea,NULL);
    PERFORM pg_temp.hch_save(parent,'review_file$ is unavailable');
    ASSERT (SELECT "review_file$" IS NULL FROM hch_catalog WHERE "ref$"=(parent->>'-1')::uuid);
    DELETE FROM a_blob_upload;
    -- Clear the attachment, then upload again so both cascade checks have a live blob.
    FOR revision IN 1..4 LOOP
        payload:=CASE revision WHEN 1 THEN 'first'::bytea WHEN 2 THEN 'replacement'::bytea
            WHEN 4 THEN 'restored'::bytea END;
        INSERT INTO a_blob_upload VALUES(902,NULL,payload IS NULL,payload,NULL);
        leaf:=pg_temp.hch_save(leaf - '902');
        ASSERT (leaf->>'902')::integer=revision AND
            (SELECT review_file$=revision FROM hch_catalog WHERE ref$=(leaf->>'-1')::uuid),leaf::text;
        IF payload IS NULL THEN
            ASSERT NOT EXISTS (SELECT FROM a_blob WHERE owner=(leaf->>'-1')::uuid AND field_id=902);
        ELSE
            ASSERT EXISTS (SELECT FROM a_blob WHERE owner=(leaf->>'-1')::uuid AND field_id=902 AND version=revision AND data=payload);
        END IF;
    END LOOP;
    CREATE OR REPLACE FUNCTION a_before_delete_trigger_dispatch(in_trigger_name text, in_ctx a_ctx, in_result a_result, in_write_ctx a_delete_ctx)
    RETURNS a_result LANGUAGE plpgsql AS $bd$
    DECLARE ref_kind boolean;
    BEGIN
        EXECUTE format('SELECT "is_group$" FROM %s', in_write_ctx.old_data_rel) INTO ref_kind;
        IF in_trigger_name = 'review_refuse_leaf' AND NOT coalesce(ref_kind, false) THEN
            CALL a_log_error(in_result.msg, in_result.failed, 'Refused leaf delete');
        END IF;
        RETURN in_result;
    END $bd$;
    UPDATE a_type_map SET before_delete=ARRAY['review_refuse_leaf'] WHERE id='1396c';
    SELECT * INTO STRICT candidate FROM hch_catalog WHERE "ref$"=(parent->>'-1')::uuid;
    res.failed:=false;
    CALL a_call_delete_obj(ctx,res,candidate,removed);
    ASSERT res.failed AND NOT removed AND res.msg::text LIKE '%Refused leaf delete%'
       AND EXISTS (SELECT FROM hch_catalog WHERE "ref$"=(parent->>'-1')::uuid)
       AND EXISTS (SELECT FROM hch_catalog WHERE "ref$"=(leaf->>'-1')::uuid)
       AND EXISTS (SELECT FROM a_blob WHERE owner=(leaf->>'-1')::uuid AND field_id=902
           AND version=4 AND data='restored'::bytea),res.msg::text;
    UPDATE a_type_map SET before_delete=ARRAY['review_allow_cascade'] WHERE id='1396c';
    res:=NULL; res.failed:=false;
    CALL a_call_delete_obj(ctx,res,candidate,removed);
    ASSERT NOT res.failed AND removed
       AND NOT EXISTS (SELECT FROM hch_catalog WHERE "ref$" IN ((parent->>'-1')::uuid,(leaf->>'-1')::uuid))
       AND NOT EXISTS (SELECT FROM a_blob WHERE owner=(leaf->>'-1')::uuid AND field_id=902),res.msg::text;
END $blob$;
ROLLBACK;

BEGIN;
SET LOCAL search_path=demo_typeser,pg_temp;
SET LOCAL typeser.environment='dev';
\ir hierarchy-fixture.sql
DO $print_site$
DECLARE ctx a_ctx:=pg_temp.hch_actor(); res a_result; reply jsonb; template_code integer; home_site uuid:=ctx.site;
BEGIN
    SELECT min(code) INTO template_code FROM a_print_template_site WHERE site=ctx.site;
    ASSERT template_code IS NOT NULL;
    res.failed:=false;
    CALL a_call_print_template(ctx,res,jsonb_build_object('action','read','code',template_code),reply);
    ASSERT NOT res.failed AND reply->'data' ? 'source',res.msg::text;
    UPDATE a_print_template_site SET owner_code=NULL WHERE site=ctx.site AND code=template_code;
    reply:=NULL;
    CALL a_call_print_template(ctx,res,jsonb_build_object('action','read','code',template_code),reply);
    ASSERT res.failed AND reply IS NULL,'An ownerless template requires an explicit site policy';
    UPDATE a_print_template_site SET owner_code=(SELECT ('x'||right(id,4))::bit(16)::int FROM a_type_map WHERE type_name='demo_payment_kind')
        WHERE site=ctx.site AND code=template_code;
    res.failed:=false;
    CALL a_call_print_template(ctx,res,jsonb_build_object('action','read','code',template_code),reply);
    ASSERT NOT res.failed AND reply->'data' ? 'source','Published enum templates must open for authorized users';
    SELECT id INTO STRICT ctx.real_user_ref FROM a_auth_user WHERE email='<undefined>';
    ctx.current_user_ref:=ctx.real_user_ref; reply:=NULL;
    CALL a_call_print_template(ctx,res,jsonb_build_object('action','read','code',template_code),reply);
    ASSERT res.failed AND reply IS NULL, 'Visitor cannot read a print template';
    res.failed:=false; ctx.current_user_ref:=NULL; ctx.real_user_ref:=NULL; reply:=NULL;
    CALL a_call_print_template(ctx,res,jsonb_build_object('action','read','code',template_code),reply);
    ASSERT res.failed AND reply IS NULL;
    ctx:=pg_temp.hch_actor(); res.failed:=false; res.msg:=NULL;
    ctx.site:=a_runtime_site_ref(3::smallint); reply:=NULL;
    ASSERT ctx.site IS DISTINCT FROM home_site;
    CALL a_call_print_template(ctx,res,jsonb_build_object('action','read','code',template_code),reply);
    ASSERT res.failed AND reply IS NULL;
    ctx.site:=home_site; res.failed:=false; res.msg:=NULL;
    CALL a_call_print_template(ctx,res,'{"action":"read","code":"invalid"}',reply);
    ASSERT res.failed AND res.msg::text LIKE '%Invalid template key%';
    CREATE OR REPLACE FUNCTION a_runtime_write_refusal(ctx a_ctx) RETURNS text LANGUAGE sql STABLE AS 'SELECT ''Read-only fixture''::text';
    res.failed:=false; res.msg:=NULL;
    CALL a_call_print_template(ctx,res,jsonb_build_object('action','read','code',template_code),reply);
    ASSERT NOT res.failed AND (reply #>> '{data,editable}')::boolean IS FALSE;
    reply:=NULL;
    CALL a_call_print_template(ctx,res,jsonb_build_object('action','restore','code',template_code),reply);
    ASSERT res.failed AND reply IS NULL;
END $print_site$;
ROLLBACK;

BEGIN;
SET LOCAL search_path=demo_typeser,pg_temp;
SET LOCAL typeser.environment='dev';
\ir hierarchy-fixture.sql
DO $filter_family$
DECLARE
    parent jsonb; child jsonb; other jsonb; candidate uuid; inclusion boolean; cmp int; matches boolean;
    descriptor text; plan jsonb; rule jsonb; predicate text;
BEGIN
    parent:=pg_temp.hch_save('{"-2":"Hierarchy filter root","-7":true}');
    child:=pg_temp.hch_save(jsonb_build_object('-2','Hierarchy filter child','-6',parent->'-1'));
    other:=pg_temp.hch_save('{"-2":"Hierarchy filter outsider"}');
    SELECT id INTO STRICT descriptor FROM a_type_map WHERE type_name='hch_catalog$_ref';
    FOREACH cmp IN ARRAY ARRAY[3,10] LOOP
        rule:=jsonb_build_object('1','00000000-0000-0000-0000-'||lpad(to_hex(cmp),8,'0')||a_www_type_suffix_from_code(-1186),
            '4',true,'8','{"1":[1]}'::jsonb,'9',jsonb_build_object('1',jsonb_build_array(0,parent->>'-1')));
        plan:=jsonb_build_object('paths', jsonb_build_object('[1]',jsonb_build_object('expr','$1::uuid','type',descriptor,'role','r')));
        CALL a_list_filter_item(jsonb_build_object('site',a_runtime_site_ref(2::smallint)),rule,plan,predicate);
        SET LOCAL ROLE r1_runtime;
        FOREACH candidate IN ARRAY ARRAY[(parent->>'-1')::uuid,(child->>'-1')::uuid,(other->>'-1')::uuid] LOOP
            EXECUTE 'SELECT '||predicate INTO matches USING candidate;
            inclusion:=candidate<>(other->>'-1')::uuid;
            ASSERT matches IS NOT DISTINCT FROM (CASE cmp WHEN 3 THEN inclusion ELSE NOT inclusion END),predicate;
        END LOOP;
        RESET ROLE;
    END LOOP;
    CREATE POLICY rev_hidden_filter_root ON hch_catalog AS RESTRICTIVE FOR SELECT TO r1_runtime USING (description$<>'Hierarchy filter root');
    SET LOCAL ROLE r1_runtime;
    EXECUTE 'SELECT '||predicate INTO matches USING (child->>'-1')::uuid;
    ASSERT matches,'A hidden hierarchy root must not qualify a child';
    RESET ROLE;
END $filter_family$;
ROLLBACK;
