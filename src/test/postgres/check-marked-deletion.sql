-- Run on a local publication of the Warehouse demo template. All test data, schema
-- extensions and map entries, including the BeforeDelete fixture, roll back.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL search_path = demo_typeser,pg_temp;
SET LOCAL client_min_messages = warning;
SET LOCAL typeser.environment = 'dev';

CREATE TYPE del_probe_line AS ("sku$" "demo_sku$_ref","peer$" "demo_stock_document$_ref",
    "refs$" "demo_sku$_ref"[],"owners$" demo_attachment_owner[],"mixed$" demo_field_value);
CREATE TYPE del_probe_raw AS ("branch$" del_probe_line,"rows$" del_probe_line[]);
CREATE DOMAIN del_probe_one AS del_probe_raw;
CREATE TYPE del_probe_section AS ("delivery$" del_probe_one,"items$" del_probe_line[],"row_parent$" integer);
ALTER TABLE demo_stock_document ADD "probe$" del_probe_section, ADD "tree$" del_probe_section[];
ALTER TABLE demo_sku_kind ADD "del_link$" "demo_stock_document$_ref", ADD "is_deleted$" sys_bool DEFAULT true;
ALTER TABLE demo_sku_value ADD "del_link$" "demo_stock_document$_ref";
ALTER TABLE demo_practice_settings ADD "del_link$" "demo_stock_document$_ref";
INSERT INTO a_type_map(t_typ,typ,id,type_name,pg_object_kind,type_oid,class_oid)
SELECT v.kind::a_t_typ,'md_memory_object',v.id,v.name,CASE WHEN v.kind='s' THEN 'domain' ELSE 'type' END,
    p.oid,nullif(p.typrelid,0) FROM (VALUES ('c','1d901','del_probe_line'),('r','2d902','del_probe_raw'),
    ('s','1d902','del_probe_one'),('c','1d903','del_probe_section')) v(kind,id,name)
JOIN pg_type p ON p.oid = v.name::regtype;

CREATE FUNCTION pg_temp.del_field(owner_name text, field_name text, role a_attr_typ, code text, value_type text) RETURNS void
LANGUAGE sql AS $$
    INSERT INTO a_type_field_map(owner_t_typ,owner_typ,owner_id,owner_name,field_typ,field_id,field_name,field_type_id,
        field_type_t_typ,field_type_typ,field_type_name,pg_object_kind,type_oid,class_oid,attnum)
    SELECT o.t_typ,o.typ,o.id,o.type_name,$3,$4,$2,v.id,v.t_typ,v.typ,v.type_name,o.pg_object_kind,o.type_oid,o.class_oid,a.attnum
    FROM a_type_map o JOIN pg_attribute a ON a.attrelid=o.class_oid AND a.attname=$2
    CROSS JOIN a_type_map v WHERE o.type_name=$1 AND v.type_name=$5;
$$;
SELECT pg_temp.del_field(v.o,v.f,v.role::a_attr_typ,v.code,v.t) FROM (VALUES
 ('del_probe_line','sku$','a','1','demo_sku$_ref'),('del_probe_line','peer$','a','2','demo_stock_document$_ref'),
 ('del_probe_line','refs$','t','3','demo_sku$_ref'),('del_probe_line','owners$','t','4','demo_attachment_owner'),
 ('del_probe_line','mixed$','a','5','demo_field_value'),('del_probe_raw','branch$','e','1','del_probe_line'),
 ('del_probe_raw','rows$','t','2','del_probe_line'),('del_probe_section','delivery$','e','1','del_probe_one'),
 ('del_probe_section','items$','t','2','del_probe_line'),('del_probe_section','row_parent$','s','-17','sys_integer'),
 ('demo_stock_document','probe$','e','901','del_probe_section'),('demo_stock_document','tree$','t','902','del_probe_section'),
 ('demo_sku_kind','del_link$','a','901','demo_stock_document$_ref'),('demo_sku_kind','is_deleted$','a','902','sys_bool'),
 ('demo_sku_value','del_link$','i','901','demo_stock_document$_ref'),('demo_practice_settings','del_link$','a','901','demo_stock_document$_ref')
) v(o,f,role,code,t);

DO $matrix$
DECLARE
    ctx a_ctx;
    result a_result;
    doc demo_stock_document;
    sku uuid;
    replacement uuid;
    choice_id uuid;
    unmarked_kind uuid;
    settings_ref uuid;
    a uuid := '00000000-0000-4000-8000-010000000d80';
    b uuid := '00000000-0000-4000-8000-020000000d80';
    c uuid := '00000000-0000-4000-8000-030000000d80';
    scan a_reference_hit;
    req jsonb;
    out_data jsonb;
    type_names jsonb;
    line jsonb;
    section jsonb;
    actual text[];
BEGIN
    SELECT id INTO STRICT ctx.current_user_ref FROM a_auth_user WHERE email='1@localhost' AND dba;
    ctx.real_user_ref := ctx.current_user_ref; ctx.site := a_runtime_site_ref(2::smallint);
    CALL a_set_user_context(ctx); result.failed := false;
    SELECT "ref$" INTO STRICT sku FROM demo_sku WHERE NOT coalesce("is_group$",false) ORDER BY "ref$" LIMIT 1;
    CALL a_call_www_reference_tools(ctx,result,'{"action":"types"}',out_data);
    type_names := out_data->'data';
    CALL a_call_www_reference_tools(ctx,result,'{"action":"types","include_ids":true}',out_data);
    IF NOT (out_data->'data' @> jsonb_build_array(jsonb_build_object('name','demo_sku','id',a_www_persistent_type_id(sku))))
        OR type_names IS DISTINCT FROM (SELECT jsonb_agg(entry->'name' ORDER BY pos)
            FROM jsonb_array_elements(out_data->'data') WITH ORDINALITY AS entries(entry,pos)) THEN
        RAISE EXCEPTION 'Reference type IDs and legacy names must describe the same published types';
    END IF;
    CALL a_call_www_reference_tools(ctx,result,'{"action":"types","include_ids":true,"leaf_type_id":"unavailable"}',out_data);
    IF out_data->'data' IS DISTINCT FROM '[]'::jsonb THEN RAISE EXCEPTION 'Type IDs must respect the leaf type filter'; END IF;
    SELECT "ref$" INTO STRICT replacement FROM demo_sku WHERE "ref$" <> sku ORDER BY "ref$" LIMIT 1;
    SELECT "ref$" INTO STRICT choice_id FROM demo_sku_kind LIMIT 1;
    SELECT "ref$" INTO STRICT unmarked_kind FROM demo_sku_kind LIMIT 1;
    SELECT "ref$" INTO STRICT settings_ref FROM demo_practice_settings LIMIT 1;
    -- The explorer and reference search share the same singleton reader and site/row policies.
    EXECUTE 'CREATE POLICY sm_visible_settings ON demo_practice_settings FOR SELECT TO r1_runtime USING (true)';
    CALL a_call_www_reference_tools(ctx,result,jsonb_build_object('action','settings','target',settings_ref),out_data);
    IF out_data #>> '{data,-1}' IS DISTINCT FROM settings_ref::text THEN RAISE EXCEPTION 'Visible settings did not open'; END IF;
    EXECUTE 'CREATE POLICY sm_hidden_settings ON demo_practice_settings AS RESTRICTIVE FOR SELECT TO r1_runtime USING (false)';
    CALL a_call_www_reference_tools(ctx,result,jsonb_build_object('action','settings','target',settings_ref),out_data);
    IF out_data->'data' IS DISTINCT FROM 'null'::jsonb THEN RAISE EXCEPTION 'Restricted settings were disclosed'; END IF;
    EXECUTE 'DROP POLICY sm_visible_settings ON demo_practice_settings';
    EXECUTE 'DROP POLICY sm_hidden_settings ON demo_practice_settings';
    SELECT d.* INTO STRICT doc FROM demo_stock_document d JOIN demo_stock_kind k ON k."ref$"=d."kind$"
        WHERE k."predefined_name$"='receipt$' AND cardinality(d."lines$")>0 LIMIT 1;
    doc."posted$" := false; doc."is_deleted$" := true; doc."version$" := 0;
    doc."date$" := localtimestamp + interval '2 years'; doc."predefined_name$" := NULL;
    doc."code$" := 'DEL-A'; doc."ref$" := a; INSERT INTO demo_stock_document SELECT doc.*;
    doc."code$" := 'DEL-B'; doc."ref$" := b; INSERT INTO demo_stock_document SELECT doc.*;
    doc."code$" := 'DEL-C'; doc."ref$" := c; INSERT INTO demo_stock_document SELECT doc.*;
    IF NOT (a_marked_candidates(ctx,ARRAY[a]) @> jsonb_build_array(jsonb_build_object(
        'ref',a,'type','demo_stock_document','type_id',a_www_persistent_type_id(a)))) THEN
        RAISE EXCEPTION 'Marked object does not identify its published type';
    END IF;
    line := jsonb_build_object('sku$',sku,'peer$',b,'refs$',jsonb_build_array(sku,replacement,sku),
        'owners$',jsonb_build_array(b,b),'mixed$',jsonb_build_object('r',choice_id));
    section := jsonb_build_object('delivery$',jsonb_build_object('rows$',jsonb_build_array(line,line)),
                                  'items$',jsonb_build_array(line),'row_parent$',0);
    UPDATE demo_stock_document t SET "probe$"=jsonb_populate_record(NULL::del_probe_section,section),
        "tree$"=ARRAY[jsonb_populate_record(NULL::del_probe_section,section),jsonb_populate_record(NULL::del_probe_section,section)]
        WHERE t."ref$"=a;
    SELECT array_agg(h.field_path) INTO actual FROM a_find_references(ARRAY[sku,replacement,choice_id,b]) h WHERE h.source_ref=a;
    IF NOT ARRAY['probe$.delivery$.rows$[2].sku$','tree$[2].items$[1].refs$[3]',
        'tree$[1].delivery$.rows$[2].owners$[2]','tree$[2].delivery$.rows$[1].mixed$'] <@ actual THEN
        RAISE EXCEPTION 'Missing composite, union, tree or array position: %',actual;
    END IF;
    -- A malformed recursive metadata edge cannot make planning recurse forever.
    UPDATE a_type_field_map SET field_type_id='1d903',field_type_t_typ='c' WHERE owner_name='del_probe_section' AND field_id='-17';
    IF (SELECT count(*) FROM a_reference_paths(ARRAY['10d7b'])) NOT BETWEEN 5 AND 200 THEN RAISE EXCEPTION 'Unexpected reachable paths'; END IF;
    UPDATE a_type_field_map SET field_type_id='1ffd8',field_type_t_typ='d' WHERE owner_name='del_probe_section' AND field_id='-17';
    IF EXISTS (SELECT FROM a_find_references(ARRAY[sku,(repeat('0',28)||'0d7b')::uuid]) h
        WHERE h.target_ref <> sku) THEN RAISE EXCEPTION 'Empty references are not identities'; END IF;
    SELECT h.* INTO STRICT scan FROM a_find_references(ARRAY[sku],ctx.site) h WHERE h.source_ref=a
        AND h.field_path='tree$[2].delivery$.rows$[1].refs$[3]';
    req := jsonb_build_object('action','replace','target',sku,'replacement',replacement,'hit',to_jsonb(scan));
    BEGIN
        CALL a_call_www_reference_tools(ctx,result,jsonb_set(req,'{hit,source_version}',to_jsonb('stale'::text)),out_data);
        RAISE EXCEPTION 'Stale source version accepted' USING ERRCODE='P0123';
    EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE '%source changed%' THEN RAISE; END IF; END;
    CALL a_call_www_reference_tools(ctx,result,req,out_data);
    IF result.failed THEN RAISE EXCEPTION 'Nested reference replacement failed: %',result.msg; END IF;
    IF NOT EXISTS (SELECT FROM a_find_references(replacement) h WHERE h.source_ref=a AND h.field_path=scan.field_path)
       OR NOT EXISTS (SELECT FROM a_find_references(sku) h WHERE h.source_ref=a AND h.field_path='tree$[2].delivery$.rows$[1].refs$[1]') THEN
        RAISE EXCEPTION 'Replacement changed the wrong array element'; END IF;
    BEGIN
        CALL a_call_www_reference_tools(ctx,result,req,out_data);
        RAISE EXCEPTION 'Stale location accepted' USING ERRCODE='P0123';
    EXCEPTION WHEN raise_exception THEN NULL; END;
    SELECT h.* INTO STRICT scan FROM a_find_references(ARRAY[choice_id],ctx.site) h WHERE h.source_ref=a AND h.field_path='probe$.items$[1].mixed$';
    CALL a_call_www_reference_tools(ctx,result,jsonb_build_object('action','replace','target',choice_id,'replacement',NULL,'hit',to_jsonb(scan)),out_data);
    IF result.failed OR EXISTS (SELECT FROM a_find_references(choice_id) h WHERE h.source_ref=a AND h.field_path=scan.field_path) THEN
        RAISE EXCEPTION 'Clear of scalar-reference union failed: %',result.msg; END IF;


    UPDATE demo_sku_value SET "del_link$"=a WHERE ctid=(SELECT ctid FROM demo_sku_value LIMIT 1);
    SELECT h.* INTO STRICT scan FROM a_find_references(ARRAY[a],ctx.site) h WHERE h.source_type='demo_sku_value' AND h.field_path='del_link$';
    CALL a_call_www_reference_tools(ctx,result,jsonb_build_object('action','register_key','target',a,'hit',to_jsonb(scan)),out_data);
    IF NOT (out_data->'data' ?& ARRAY['1','2']) THEN RAISE EXCEPTION 'Register source key cannot open the record'; END IF;
    BEGIN
        CALL a_call_www_reference_tools(ctx,result,jsonb_build_object('action','replace','target',a,'replacement',sku,'hit',to_jsonb(scan)),out_data);
        RAISE EXCEPTION 'Incompatible type accepted' USING ERRCODE='P0123';
    EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE '%incompatible%' THEN RAISE; END IF; END;
    CALL a_call_www_reference_tools(ctx,result,jsonb_build_object('action','replace','target',a,'replacement',b,'hit',to_jsonb(scan)),out_data);
    IF result.failed OR NOT EXISTS (SELECT FROM demo_sku_value WHERE "del_link$"=b) THEN RAISE EXCEPTION 'Register editor replacement failed: %',result.msg; END IF;
    UPDATE demo_sku_value SET "del_link$"=NULL WHERE "del_link$"=b;
    UPDATE demo_sku_kind SET "del_link$"=a WHERE "ref$"=unmarked_kind;
    UPDATE demo_practice_settings SET "del_link$"=a WHERE "ref$"=settings_ref;
    IF NOT EXISTS (SELECT FROM a_find_references(a) h WHERE h.source_ref=unmarked_kind AND h.source_is_deleted IS NULL)
       OR NOT EXISTS (SELECT FROM a_find_references(a) h WHERE h.source_type='demo_practice_settings') THEN
        RAISE EXCEPTION 'An unmarked type or settings row was omitted'; END IF;
    IF EXISTS (SELECT FROM jsonb_array_elements(a_marked_candidates(ctx,ARRAY[unmarked_kind,settings_ref])) c) THEN
        RAISE EXCEPTION 'A type without the standard mark became a deletion candidate'; END IF;
    CALL a_call_delete_marked_objects(ctx,result,ARRAY[a,b],true,out_data);
    IF EXISTS (SELECT FROM jsonb_array_elements(out_data) x WHERE x->>'status'<>'blocked') THEN
        RAISE EXCEPTION 'A live unmarkable source must protect the chain: %',out_data; END IF;

    EXECUTE 'CREATE POLICY del_probe_hidden ON demo_sku_kind AS RESTRICTIVE FOR SELECT TO r1_runtime USING ("del_link$" IS NULL)';
    IF EXISTS (SELECT FROM a_find_references(ARRAY[a],ctx.site) h WHERE h.source_ref=unmarked_kind) THEN RAISE EXCEPTION 'Hidden source was disclosed'; END IF;
    UPDATE demo_practice_settings SET "del_link$"=NULL WHERE "ref$"=settings_ref;
    CALL a_call_delete_marked_objects(ctx,result,ARRAY[a],false,out_data);
    IF out_data#>>'{0,status}' <> 'blocked' THEN RAISE EXCEPTION 'Hidden source failed to protect target'; END IF;
    EXECUTE 'DROP POLICY del_probe_hidden ON demo_sku_kind';
    UPDATE demo_sku_kind SET "del_link$"=NULL WHERE "ref$"=unmarked_kind;
    UPDATE demo_practice_settings SET "del_link$"=NULL WHERE "ref$"=settings_ref;
    -- The parent sorts before its child within the same strongly connected component.
    ALTER TABLE demo_stock_document ADD "parent$" "demo_stock_document$_ref";
    PERFORM pg_temp.del_field('demo_stock_document','parent$','s','-6','demo_stock_document$_ref');
    UPDATE demo_stock_document SET parent$=least(a,b) WHERE ref$=greatest(a,b);
    -- The document A points to B through nested fields. Add B -> C -> A.
    UPDATE demo_stock_document SET "probe$"=jsonb_populate_record(NULL::del_probe_section,
        jsonb_build_object('items$',jsonb_build_array(jsonb_build_object('peer$',CASE WHEN "ref$"=b THEN c ELSE a END))))
        WHERE "ref$" IN (b,c);
    CALL a_call_delete_marked_objects(ctx,result,ARRAY[a,b,c],true,out_data);
    IF jsonb_array_length(out_data) <> 3 OR EXISTS (SELECT FROM jsonb_array_elements(out_data) x WHERE x->>'status'<>'ready') THEN
        RAISE EXCEPTION 'A closed marked cycle must be ready: %',out_data; END IF;
    BEGIN
        CALL a_call_delete_marked_objects(ctx,result,ARRAY[a,b,c],false,out_data);
        IF EXISTS (SELECT FROM demo_stock_document WHERE "ref$" IN (a,b,c)) OR
            EXISTS (SELECT FROM jsonb_array_elements(out_data) x WHERE x->>'status'<>'deleted') THEN
            RAISE EXCEPTION 'A closed marked cycle must be deleted atomically: %',out_data; END IF;
        RAISE EXCEPTION USING ERRCODE='P3402',MESSAGE='Restore the chain fixture';
    EXCEPTION WHEN SQLSTATE 'P3402' THEN NULL;
    END;
    UPDATE demo_stock_document SET parent$=NULL WHERE ref$=greatest(a,b);
    SELECT h.* INTO STRICT scan FROM a_find_references(ARRAY[a],ctx.site) h WHERE h.source_ref=c AND h.field_path='probe$.items$[1].peer$';
    CALL a_call_www_reference_tools(ctx,result,jsonb_build_object('action','replace','target',a,'replacement',NULL,'hit',to_jsonb(scan)),out_data);
    IF result.failed THEN RAISE EXCEPTION 'Cycle repair failed: %',result.msg; END IF;
    CALL a_call_delete_marked_objects(ctx,result,ARRAY[b,c],true,out_data);
    IF EXISTS (SELECT FROM jsonb_array_elements(out_data) x WHERE x->>'status'<>'blocked') THEN RAISE EXCEPTION 'Selective deletion escaped its selection'; END IF;
    CALL a_call_delete_marked_objects(ctx,result,ARRAY[a,b,c],true,out_data);
    IF (SELECT count(*) FROM demo_stock_document WHERE "ref$" IN (a,b,c)) <> 3 OR
        EXISTS (SELECT FROM jsonb_array_elements(out_data) x WHERE x->>'status'<>'ready') THEN RAISE EXCEPTION 'Dry run did not resolve the chain'; END IF;
    CALL a_call_delete_marked_objects(ctx,result,NULL,true,out_data);
    IF (SELECT count(*) FROM jsonb_array_elements(out_data) x WHERE (x->>'ref')::uuid IN (a,b,c)
        AND x->>'status'='ready')<>3 THEN RAISE EXCEPTION 'Full control omitted a marked candidate'; END IF;
    CALL a_call_delete_marked_objects(ctx,result,ARRAY[a,b,c],false,out_data);
    IF EXISTS (SELECT FROM demo_stock_document WHERE "ref$" IN (a,b,c)) OR
        EXISTS (SELECT FROM jsonb_array_elements(out_data) x WHERE x->>'status'<>'deleted') THEN RAISE EXCEPTION 'Physical deletion failed: %',out_data; END IF;
    IF EXISTS (SELECT FROM a_reference_tables() WHERE table_name IN ('a_event_log','md_dynamic_view','app_web_socket') OR left(id,1)<>'1') THEN
        RAISE EXCEPTION 'A platform or auxiliary table entered the graph'; END IF;
    SELECT r."recorder$" INTO STRICT a FROM demo_sku_stock r LIMIT 1;
    IF NOT EXISTS (SELECT FROM a_find_references(a) h WHERE h.source_type='demo_sku_stock' AND NOT h.blocks_deletion AND h.recorder_ref=a) THEN
        RAISE EXCEPTION 'Movements must be discoverable and removed with their recorder'; END IF;
    SELECT h.* INTO STRICT scan FROM demo_sku_value v,LATERAL a_find_references(ARRAY[v."sku$"::uuid],ctx.site) h
        WHERE h.source_type='demo_sku_value' AND h.field_path='sku$' AND h.blocks_deletion LIMIT 1;
    IF NOT scan.clear_removes_value THEN RAISE EXCEPTION 'Missing characteristic row ownership'; END IF;
    req := jsonb_build_object('action','replace','target',scan.target_ref,'replacement',NULL,'hit',to_jsonb(scan));
    BEGIN
        CALL a_call_www_reference_tools(ctx,result,req,out_data);
        RAISE EXCEPTION 'Removed a characteristic without confirmation' USING ERRCODE='P0123';
    EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE '%Confirm removal%' THEN RAISE; END IF; END;
    CALL a_call_www_reference_tools(ctx,result,req || '{"remove_value":true}',out_data);
    IF result.failed OR EXISTS (SELECT FROM demo_sku_value t WHERE to_jsonb(t) @> scan.source_key) THEN
        RAISE EXCEPTION 'Characteristic removal did not use the selected record: %',result.msg; END IF;
END;
$matrix$;
-- A fixture configuration opts SKU into physical deletion. The stock document
-- keeps its real published handlers. Other dispatch names still use the real dispatcher.
ALTER FUNCTION a_before_delete_trigger_dispatch(text,a_ctx,a_result,a_delete_ctx) RENAME TO del_probe_original_dispatch;
CREATE FUNCTION a_before_delete_trigger_dispatch(in_trigger_name text,in_ctx a_ctx,in_result a_result,in_write_ctx a_delete_ctx)
RETURNS a_result LANGUAGE plpgsql AS $$
BEGIN
    IF in_trigger_name = 'event_probe_allow_sku' THEN RETURN in_result; END IF;
    RETURN del_probe_original_dispatch(in_trigger_name,in_ctx,in_result,in_write_ctx);
END;
$$;
DO $administration$
DECLARE
    ctx a_ctx;
    result a_result;
    out_data jsonb;
    sku demo_sku;
    doc demo_stock_document;
    folder uuid := '00000000-0000-4000-8000-110000000d7b';
    child uuid := '00000000-0000-4000-8000-120000000d7b';
    recorder uuid := '00000000-0000-4000-8000-130000000d80';
    fake_recorder uuid := '00000000-0000-4000-8000-140000000963';
    warehouse_ref uuid;
    author uuid;
    work_sku uuid;
    predefined uuid;
BEGIN
    SELECT id INTO STRICT ctx.current_user_ref FROM a_auth_user WHERE email='1@localhost' AND dba;
    ctx.real_user_ref:=ctx.current_user_ref; ctx.site:=a_runtime_site_ref(2::smallint);
    CALL a_set_user_context(ctx); result.failed:=false;
    SELECT t.* INTO STRICT sku FROM demo_sku t WHERE NOT t."is_group$" LIMIT 1;
    sku."ref$":=folder;sku."predefined_name$":=NULL;sku."is_deleted$":=true;sku."is_group$":=true;sku."parent$":=(repeat('0',28) || '0d7b')::uuid;
    SELECT max("code$")+1 INTO sku."code$" FROM demo_sku;
    INSERT INTO demo_sku SELECT (jsonb_populate_record(sku, '{"kind$":null,"uom$":null}')).*;
    sku."ref$":=child;sku."code$":=sku."code$"+1;sku."is_group$":=false;sku."parent$":=folder;
    INSERT INTO demo_sku SELECT sku.*;
    SELECT d.* INTO STRICT doc FROM demo_stock_document d WHERE cardinality(d."lines$")>0 LIMIT 1;
    doc."code$":='DEL-CHAIN';doc."ref$":=recorder;doc."predefined_name$":=NULL;doc."version$":=0;
    doc."posted$":=false;doc."is_deleted$":=true;doc."date$":=localtimestamp+interval '2 years';
    doc."probe$":=jsonb_populate_record(NULL::del_probe_section,jsonb_build_object('items$',jsonb_build_array(jsonb_build_object('sku$',child))));
    INSERT INTO demo_stock_document SELECT doc.*;
    CALL a_call_delete_marked_objects(ctx,result,ARRAY[folder,child,recorder],true,out_data);
    IF NOT EXISTS (SELECT FROM jsonb_array_elements(out_data) x WHERE x->>'ref'=child::text AND x->>'status'='refused')
        THEN RAISE EXCEPTION 'Control predicted deletion without an authorization handler'; END IF;
    CALL a_call_delete_marked_objects(ctx,result,ARRAY[folder,child,recorder],false,out_data);
    IF NOT EXISTS (SELECT FROM jsonb_array_elements(out_data) x WHERE x->>'ref'=child::text AND x->>'status'='refused')
        OR EXISTS (SELECT FROM demo_stock_document WHERE "ref$"=recorder)
        OR NOT EXISTS (SELECT FROM demo_sku WHERE "ref$"=folder) THEN RAISE EXCEPTION 'Independent refusal did not preserve dependent folder: %',out_data; END IF;
    UPDATE a_type_map SET before_delete=ARRAY['event_probe_allow_sku'] WHERE type_name='demo_sku';
    SELECT "ref$" INTO STRICT predefined FROM demo_sku WHERE nullif("predefined_name$",'') IS NOT NULL LIMIT 1;
    UPDATE demo_sku SET "is_deleted$"=true WHERE "ref$"=predefined;
    IF a_marked_candidates(ctx,ARRAY[predefined]) <> '[]'::jsonb THEN RAISE EXCEPTION 'Predefined row became a candidate'; END IF;
    CALL a_call_delete_marked_objects(ctx,result,ARRAY[folder,child,predefined],false,out_data);
    IF jsonb_array_length(out_data)<>2 OR EXISTS (SELECT FROM demo_sku WHERE "ref$" IN (folder,child))
       OR NOT EXISTS (SELECT FROM demo_sku WHERE "ref$"=predefined) THEN RAISE EXCEPTION 'Parent dependency or predefined protection failed: %',out_data; END IF;
    INSERT INTO demo_stock_document SELECT doc.*;
    UPDATE a_type_map SET before_delete=ARRAY['event_demo_feat_work_entry$retain'] WHERE type_name='demo_stock_document';
    CALL a_call_delete_marked_objects(ctx,result,ARRAY[recorder],false,out_data);
    IF out_data#>>'{0,status}' <> 'refused' OR out_data#>>'{0,reason}' NOT LIKE '%retained%' THEN RAISE EXCEPTION 'BeforeDelete refusal missing: %',out_data; END IF;
    SELECT "ref$" INTO STRICT warehouse_ref FROM demo_warehouse LIMIT 1;SELECT "ref$" INTO STRICT author FROM app_user LIMIT 1;
    SELECT "ref$" INTO STRICT work_sku FROM demo_sku LIMIT 1;
    INSERT INTO demo_feat_service_policy ("recorder$","rn$","period$","active$","warehouse$","author$","target$")
        VALUES(fake_recorder,1,localtimestamp,true,warehouse_ref,author,1);
    INSERT INTO demo_feat_time ("recorder$","rn$","period$","active$","warehouse$","author$","sku$","hours$")
        VALUES(fake_recorder,1,localtimestamp,true,warehouse_ref,author,work_sku,1);
    IF (SELECT count(DISTINCT h.source_type) FROM a_find_references(warehouse_ref) h
        WHERE h.source_type IN ('demo_feat_time','demo_feat_service_policy') AND h.recorder_ref=fake_recorder AND h.blocks_deletion)<>2 THEN
        RAISE EXCEPTION 'Information or turnover register source missing'; END IF;
    ctx.real_user_ref:=overlay(ctx.current_user_ref::text placing 'abcdefff' from 1 for 8)::uuid;
    BEGIN
        CALL a_call_www_reference_tools(ctx,result,'{"action":"candidates"}',out_data);
        RAISE EXCEPTION 'Impersonated administrator admitted' USING ERRCODE='P0123';
    EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE '%administrator%' THEN RAISE; END IF; END;
END;
$administration$;
ROLLBACK;
