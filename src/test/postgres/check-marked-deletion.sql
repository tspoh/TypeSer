-- Run on a local publication of the Warehouse demo template. All test data, schema
-- extensions and map entries, including the BeforeDelete fixture, roll back.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL search_path = demo_typeser,pg_temp;
SET LOCAL client_min_messages = warning;
SET LOCAL typeser.environment = 'dev';

CREATE TYPE del_probe_line AS ("sku$" "demo_sku$_ref","peer$" "demo_purchase_receipt$_ref",
    "refs$" "demo_sku$_ref"[],"owners$" demo_attachment_owner[],"mixed$" demo_field_value);
CREATE TYPE del_probe_raw AS ("branch$" del_probe_line,"rows$" del_probe_line[]);
CREATE DOMAIN del_probe_one AS del_probe_raw;
CREATE TYPE del_probe_section AS ("delivery$" del_probe_one,"items$" del_probe_line[],"row_parent$" integer);
ALTER TABLE demo_purchase_receipt ADD "probe$" del_probe_section, ADD "tree$" del_probe_section[];
ALTER TABLE demo_sku_kind ADD "del_link$" "demo_purchase_receipt$_ref", ADD "is_deleted$" sys_bool DEFAULT true;
ALTER TABLE demo_sku_value ADD "del_link$" "demo_purchase_receipt$_ref";
ALTER TABLE demo_practice_settings ADD "del_link$" "demo_purchase_receipt$_ref";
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
 ('del_probe_line','sku$','a','1','demo_sku$_ref'),('del_probe_line','peer$','a','2','demo_purchase_receipt$_ref'),
 ('del_probe_line','refs$','t','3','demo_sku$_ref'),('del_probe_line','owners$','t','4','demo_attachment_owner'),
 ('del_probe_line','mixed$','a','5','demo_field_value'),('del_probe_raw','branch$','e','1','del_probe_line'),
 ('del_probe_raw','rows$','t','2','del_probe_line'),('del_probe_section','delivery$','e','1','del_probe_one'),
 ('del_probe_section','items$','t','2','del_probe_line'),('del_probe_section','row_parent$','s','-17','sys_integer'),
 ('demo_purchase_receipt','probe$','e','901','del_probe_section'),('demo_purchase_receipt','tree$','t','902','del_probe_section'),
 ('demo_sku_kind','del_link$','a','901','demo_purchase_receipt$_ref'),('demo_sku_kind','is_deleted$','a','902','sys_bool'),
 ('demo_sku_value','del_link$','i','901','demo_purchase_receipt$_ref'),('demo_practice_settings','del_link$','a','901','demo_purchase_receipt$_ref')
) v(o,f,role,code,t);

DO $matrix$
DECLARE
    ctx a_ctx;
    result a_result;
    doc demo_purchase_receipt;
    sku uuid;
    replacement uuid;
    choice_id uuid;
    unmarked_kind uuid;
    settings_ref uuid;
    a uuid := '00000000-0000-4000-8000-010000000dde';
    b uuid := '00000000-0000-4000-8000-020000000dde';
    c uuid := '00000000-0000-4000-8000-030000000dde';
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
    SELECT d.* INTO STRICT doc FROM demo_purchase_receipt d WHERE cardinality(d."lines$")>0 LIMIT 1;
    doc."posted$" := false; doc."is_deleted$" := true; doc."version$" := 0;
    doc."date$" := localtimestamp + interval '2 years'; doc."predefined_name$" := NULL;
    doc."code$" := 'DEL-A'; doc."ref$" := a; INSERT INTO demo_purchase_receipt SELECT doc.*;
    doc."code$" := 'DEL-B'; doc."ref$" := b; INSERT INTO demo_purchase_receipt SELECT doc.*;
    doc."code$" := 'DEL-C'; doc."ref$" := c; INSERT INTO demo_purchase_receipt SELECT doc.*;
    IF NOT (a_marked_candidates(ctx,ARRAY[a]) @> jsonb_build_array(jsonb_build_object(
        'ref',a,'type','demo_purchase_receipt','type_id',a_www_persistent_type_id(a)))) THEN
        RAISE EXCEPTION 'Marked object does not identify its published type';
    END IF;
    line := jsonb_build_object('sku$',sku,'peer$',b,'refs$',jsonb_build_array(sku,replacement,sku),
        'owners$',jsonb_build_array(b,b),'mixed$',jsonb_build_object('r',choice_id));
    section := jsonb_build_object('delivery$',jsonb_build_object('rows$',jsonb_build_array(line,line)),
                                  'items$',jsonb_build_array(line),'row_parent$',0);
    UPDATE demo_purchase_receipt t SET "probe$"=jsonb_populate_record(NULL::del_probe_section,section),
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
    ALTER TABLE demo_purchase_receipt ADD "parent$" "demo_purchase_receipt$_ref";
    PERFORM pg_temp.del_field('demo_purchase_receipt','parent$','s','-6','demo_purchase_receipt$_ref');
    UPDATE demo_purchase_receipt SET parent$=least(a,b) WHERE ref$=greatest(a,b);
    -- The document A points to B through nested fields. Add B -> C -> A.
    UPDATE demo_purchase_receipt SET "probe$"=jsonb_populate_record(NULL::del_probe_section,
        jsonb_build_object('items$',jsonb_build_array(jsonb_build_object('peer$',CASE WHEN "ref$"=b THEN c ELSE a END))))
        WHERE "ref$" IN (b,c);
    CALL a_call_delete_marked_objects(ctx,result,ARRAY[a,b,c],true,out_data);
    IF jsonb_array_length(out_data) <> 3 OR EXISTS (SELECT FROM jsonb_array_elements(out_data) x WHERE x->>'status'<>'ready') THEN
        RAISE EXCEPTION 'A closed marked cycle must be ready: %',out_data; END IF;
    BEGIN
        CALL a_call_delete_marked_objects(ctx,result,ARRAY[a,b,c],false,out_data);
        IF EXISTS (SELECT FROM demo_purchase_receipt WHERE "ref$" IN (a,b,c)) OR
            EXISTS (SELECT FROM jsonb_array_elements(out_data) x WHERE x->>'status'<>'deleted') THEN
            RAISE EXCEPTION 'A closed marked cycle must be deleted atomically: %',out_data; END IF;
        RAISE EXCEPTION USING ERRCODE='P3402',MESSAGE='Restore the chain fixture';
    EXCEPTION WHEN SQLSTATE 'P3402' THEN NULL;
    END;
    UPDATE demo_purchase_receipt SET parent$=NULL WHERE ref$=greatest(a,b);
    SELECT h.* INTO STRICT scan FROM a_find_references(ARRAY[a],ctx.site) h WHERE h.source_ref=c AND h.field_path='probe$.items$[1].peer$';
    CALL a_call_www_reference_tools(ctx,result,jsonb_build_object('action','replace','target',a,'replacement',NULL,'hit',to_jsonb(scan)),out_data);
    IF result.failed THEN RAISE EXCEPTION 'Cycle repair failed: %',result.msg; END IF;
    CALL a_call_delete_marked_objects(ctx,result,ARRAY[b,c],true,out_data);
    IF EXISTS (SELECT FROM jsonb_array_elements(out_data) x WHERE x->>'status'<>'blocked') THEN RAISE EXCEPTION 'Selective deletion escaped its selection'; END IF;
    CALL a_call_delete_marked_objects(ctx,result,ARRAY[a,b,c],true,out_data);
    IF (SELECT count(*) FROM demo_purchase_receipt WHERE "ref$" IN (a,b,c)) <> 3 OR
        EXISTS (SELECT FROM jsonb_array_elements(out_data) x WHERE x->>'status'<>'ready') THEN RAISE EXCEPTION 'Dry run did not resolve the chain'; END IF;
    CALL a_call_delete_marked_objects(ctx,result,NULL,true,out_data);
    IF (SELECT count(*) FROM jsonb_array_elements(out_data) x WHERE (x->>'ref')::uuid IN (a,b,c)
        AND x->>'status'='ready')<>3 THEN RAISE EXCEPTION 'Full control omitted a marked candidate'; END IF;
    CALL a_call_delete_marked_objects(ctx,result,ARRAY[a,b,c],false,out_data);
    IF EXISTS (SELECT FROM demo_purchase_receipt WHERE "ref$" IN (a,b,c)) OR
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
CREATE TEMP TABLE del_probe_calls(phase text NOT NULL, ref uuid NOT NULL) ON COMMIT DROP;
CREATE TEMP TABLE del_probe_mutate(on_ref uuid, bump_ref uuid) ON COMMIT DROP;
CREATE TEMP TABLE del_probe_attach(on_ref uuid, ticket_ref uuid, target_owner uuid) ON COMMIT DROP;
CREATE TEMP TABLE del_probe_restore(on_ref uuid, restore_ref uuid, restore_code text) ON COMMIT DROP;
CREATE TEMP TABLE del_probe_movement(on_ref uuid, target_doc uuid, wh_ref uuid, sku_ref uuid) ON COMMIT DROP;
CREATE TEMP TABLE del_probe_audit(event text NOT NULL, object_ref uuid NOT NULL) ON COMMIT DROP;
CREATE TEMP TABLE del_probe_done_stats(done_returned bigint NOT NULL, done_total bigint NOT NULL, audit_total bigint NOT NULL, audit_scans bigint NOT NULL, nested_root_total bigint NOT NULL, nested_root_scans bigint NOT NULL, nested_all_total bigint NOT NULL, nested_inserts bigint NOT NULL, nested_deletes bigint NOT NULL) ON COMMIT DROP;
CREATE TEMP TABLE del_probe_measure_done(active boolean NOT NULL, target_events integer NOT NULL DEFAULT 0, seen_events integer NOT NULL DEFAULT 0) ON COMMIT DROP;
CREATE TEMP TABLE del_probe_p40_items(label text PRIMARY KEY, ref uuid UNIQUE NOT NULL, initial_version bigint NOT NULL) ON COMMIT DROP;
CREATE TEMP TABLE del_probe_p40_mode(mode text, extra_ref uuid) ON COMMIT DROP;
CREATE TEMP SEQUENCE del_probe_p40_stale;
CREATE TEMP SEQUENCE del_probe_p40_current;
CREATE TEMP SEQUENCE del_probe_p40_outside;
CREATE TEMP TABLE del_probe_p41_items(label text PRIMARY KEY, ref uuid UNIQUE NOT NULL) ON COMMIT DROP;
CREATE TEMP TABLE del_probe_p41_opts(update_parent boolean NOT NULL) ON COMMIT DROP;
CREATE TEMP TABLE del_probe_p42_members(ref uuid PRIMARY KEY, pos integer UNIQUE, refuse_after_odd boolean NOT NULL DEFAULT false) ON COMMIT DROP;
CREATE TEMP TABLE del_probe_p44_chain(ref uuid PRIMARY KEY, pos integer UNIQUE) ON COMMIT DROP;
CREATE TEMP TABLE del_probe_p46_group(ref uuid PRIMARY KEY, pos integer UNIQUE, refuse boolean NOT NULL DEFAULT false) ON COMMIT DROP;
INSERT INTO del_probe_measure_done VALUES (false, 0, 0);
ALTER FUNCTION a_event_log_emit(a_ctx,text,uuid,text,text,smallint,text) RENAME TO del_probe_emit_orig;
CREATE FUNCTION a_event_log_emit(in_ctx a_ctx, in_event text, in_object uuid DEFAULT NULL, in_comment text DEFAULT '',
    in_presentation text DEFAULT '', in_level smallint DEFAULT 3, in_presentation_before text DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE
    m_active boolean;
    m_target integer;
    m_seen integer;
    tok text;
    done_oid oid;
    audit_oid oid;
    nested_oid oid;
    done_ret bigint;
    done_tot bigint;
    audit_tot bigint;
    audit_sc bigint;
    nested_root_tot bigint;
    nested_root_sc bigint;
    nested_all_tot bigint;
    nested_ins bigint;
    nested_del bigint;
BEGIN
    IF in_object IS NOT NULL THEN INSERT INTO del_probe_audit VALUES (in_event, in_object); END IF;
    SELECT active, target_events INTO m_active, m_target FROM del_probe_measure_done;
    IF m_active AND in_event = '_$Data$_.Delete' THEN
        UPDATE del_probe_measure_done SET seen_events = seen_events + 1 RETURNING seen_events INTO m_seen;
        IF m_seen = m_target AND NOT EXISTS (SELECT FROM del_probe_done_stats) THEN
            tok := current_setting('r1.delete_audit_token', true);
            SELECT c.oid INTO done_oid
              FROM pg_class c
             WHERE c.relnamespace = pg_my_temp_schema()
               AND c.relname LIKE 'a_del_done_%'
               AND c.relkind = 'r';
            SELECT c.oid INTO audit_oid
              FROM pg_class c
             WHERE c.relnamespace = pg_my_temp_schema()
               AND c.relname = 'a_del_audit_' || tok
               AND c.relkind = 'r';
            SELECT c.oid INTO nested_oid
              FROM pg_class c
             WHERE c.relnamespace = pg_my_temp_schema()
               AND c.relname = 'a_del_nested_' || tok
               AND c.relkind = 'r';
            IF done_oid IS NOT NULL AND audit_oid IS NOT NULL AND nested_oid IS NOT NULL THEN
                SELECT pg_stat_get_xact_tuples_returned(done_oid),
                       pg_stat_get_xact_tuples_returned(done_oid)
                         + pg_stat_get_xact_tuples_fetched(done_oid)
                         + coalesce((SELECT sum(pg_stat_get_xact_tuples_returned(idx.indexrelid)) FROM pg_index idx WHERE idx.indrelid = done_oid), 0),
                       pg_stat_get_xact_tuples_returned(audit_oid)
                         + pg_stat_get_xact_tuples_fetched(audit_oid)
                         + coalesce((SELECT sum(pg_stat_get_xact_tuples_returned(idx.indexrelid)) FROM pg_index idx WHERE idx.indrelid = audit_oid), 0),
                       pg_stat_get_xact_numscans(audit_oid)
                         + coalesce((SELECT sum(pg_stat_get_xact_numscans(idx.indexrelid)) FROM pg_index idx WHERE idx.indrelid = audit_oid), 0),
                       pg_stat_get_xact_tuples_returned(nested_oid)
                         + pg_stat_get_xact_tuples_fetched(nested_oid)
                         + coalesce((SELECT sum(pg_stat_get_xact_tuples_returned(idx.indexrelid)) FROM pg_index idx WHERE idx.indrelid = nested_oid), 0),
                       pg_stat_get_xact_numscans(nested_oid),
                       coalesce((
                           SELECT sum(
                               pg_stat_get_xact_tuples_returned(c.oid)
                               + pg_stat_get_xact_tuples_fetched(c.oid)
                               + coalesce((SELECT sum(pg_stat_get_xact_tuples_returned(idx.indexrelid)) FROM pg_index idx WHERE idx.indrelid = c.oid), 0)
                           )
                             FROM pg_class c
                            WHERE c.relnamespace = pg_my_temp_schema()
                              AND c.relkind = 'r'
                              AND (c.relname = 'a_del_nested_' || tok OR starts_with(c.relname, 'a_del_nested_' || tok || '_'))
                       ), 0),
                       coalesce((
                           SELECT sum(pg_stat_get_xact_tuples_inserted(c.oid))
                             FROM pg_class c
                            WHERE c.relnamespace = pg_my_temp_schema()
                              AND c.relkind = 'r'
                              AND (c.relname = 'a_del_nested_' || tok OR starts_with(c.relname, 'a_del_nested_' || tok || '_'))
                       ), 0),
                       coalesce((
                           SELECT sum(pg_stat_get_xact_tuples_deleted(c.oid))
                             FROM pg_class c
                            WHERE c.relnamespace = pg_my_temp_schema()
                              AND c.relkind = 'r'
                              AND (c.relname = 'a_del_nested_' || tok OR starts_with(c.relname, 'a_del_nested_' || tok || '_'))
                       ), 0)
                  INTO done_ret, done_tot, audit_tot, audit_sc, nested_root_tot, nested_root_sc, nested_all_tot, nested_ins, nested_del;
                INSERT INTO del_probe_done_stats VALUES (done_ret, done_tot, audit_tot, audit_sc, nested_root_tot, nested_root_sc, nested_all_tot, nested_ins, nested_del);
            END IF;
        END IF;
    END IF;
    RETURN del_probe_emit_orig(in_ctx, in_event, in_object, in_comment, in_presentation, in_level, in_presentation_before);
END $$;
ALTER FUNCTION a_before_delete_trigger_dispatch(text,a_ctx,a_result,a_delete_ctx) RENAME TO del_probe_original_dispatch;
CREATE FUNCTION a_before_delete_trigger_dispatch(in_trigger_name text,in_ctx a_ctx,in_result a_result,in_write_ctx a_delete_ctx)
RETURNS a_result LANGUAGE plpgsql AS $$
DECLARE
    m record;
    a record;
    rst record;
    mv_probe record;
    mv_row demo_sku_stock;
    mv_rows demo_sku_stock[];
    tk_id text;
    wh_id_v text;
    tk_ver bigint;
    att_res a_result;
    att_saved jsonb;
    p40_item record;
    p40_mode record;
    p40_wh demo_warehouse;
    p40_removed boolean;
    p40_reply jsonb;
    p40_reason text;
    p41_label text;
    p41_folder demo_warehouse;
    p41_removed boolean;
    p42_rec record;
    p42_member demo_warehouse;
    p42_sub_res a_result;
    p42_removed boolean;
    p44_pos integer;
    p44_next demo_warehouse;
    p44_removed boolean;
    p46_rec record;
    p46_child demo_warehouse;
    p46_removed boolean;
BEGIN
    IF in_trigger_name = 'event_probe_allow_sku' THEN RETURN in_result; END IF;
    IF in_trigger_name = 'event_probe_p40' THEN
        SELECT * INTO p40_item FROM del_probe_p40_items WHERE ref = in_write_ctx.ref;
        IF p40_item.ref IS NULL THEN
            PERFORM nextval('pg_temp.del_probe_p40_outside');
            CALL a_log_error(in_result.msg, in_result.failed, 'Outside warehouse unexpectedly reached BeforeDelete');
            RETURN in_result;
        END IF;
        IF p40_item.label = 'B' THEN
            IF (SELECT "version$" FROM demo_warehouse WHERE "ref$" = p40_item.ref) = p40_item.initial_version THEN
                PERFORM nextval('pg_temp.del_probe_p40_current');
            ELSE
                PERFORM nextval('pg_temp.del_probe_p40_stale');
            END IF;
            CALL a_log_error(in_result.msg, in_result.failed, 'Business hold on B');
            RETURN in_result;
        END IF;
        SELECT * INTO STRICT p40_mode FROM del_probe_p40_mode;
        IF p40_mode.mode = 'outside_batch' THEN
            att_res := NULL; att_res.failed := false;
            CALL a_call_www_reference_tools(in_ctx, att_res,
                jsonb_build_object('action', 'delete', 'selected', jsonb_build_array(p40_mode.extra_ref)), p40_reply);
            p40_reason := p40_reply #>> '{data,0,reason}';
            CALL a_log_error(in_result.msg, in_result.failed, coalesce(p40_reason, 'Outside batch refused'));
            RETURN in_result;
        END IF;
        SELECT w.* INTO STRICT p40_wh FROM demo_warehouse w JOIN del_probe_p40_items s ON s.ref = w."ref$" WHERE s.label = 'B';
        p40_wh."description$" := 'P40 updated description';
        CALL a_call_save_obj(in_ctx, in_result, p40_wh);
        IF in_result.failed THEN RETURN in_result; END IF;
        att_res := NULL; att_res.failed := false;
        IF p40_mode.mode = 'batch' THEN
            CALL a_call_www_reference_tools(in_ctx, att_res,
                jsonb_build_object('action', 'delete', 'selected', jsonb_build_array(p40_wh."ref$")), p40_reply);
            p40_reason := p40_reply #>> '{data,0,reason}';
        ELSE
            CALL a_call_delete_obj(in_ctx, att_res, p40_wh, p40_removed);
            SELECT string_agg((substr(msg_item, 3)::jsonb) ->> 'text', ' ') INTO p40_reason
              FROM unnest(att_res.msg) msg_item WHERE left(msg_item, 2) = 'e:';
        END IF;
        CALL a_log_error(in_result.msg, in_result.failed, coalesce(p40_reason, 'Hold A'));
        RETURN in_result;
    END IF;
    IF in_trigger_name = 'event_probe_p41' THEN
        SELECT label INTO p41_label FROM del_probe_p41_items WHERE ref = in_write_ctx.ref;
        IF p41_label = 'A' THEN
            SELECT w.* INTO STRICT p41_folder FROM demo_warehouse w JOIN del_probe_p41_items s ON s.ref = w."ref$" WHERE s.label = 'B';
            CALL a_call_delete_obj(in_ctx, in_result, p41_folder, p41_removed);
        ELSIF p41_label = 'C' AND (SELECT update_parent FROM del_probe_p41_opts) THEN
            SELECT w.* INTO STRICT p41_folder FROM demo_warehouse w JOIN del_probe_p41_items s ON s.ref = w."ref$" WHERE s.label = 'B';
            p41_folder."description$" := 'P41 updated folder';
            CALL a_call_save_obj(in_ctx, in_result, p41_folder);
        END IF;
        RETURN in_result;
    END IF;
    IF in_trigger_name = 'event_probe_p44' THEN
        SELECT pos INTO p44_pos FROM del_probe_p44_chain WHERE ref = in_write_ctx.ref;
        IF p44_pos IS NOT NULL THEN
            SELECT w.* INTO p44_next FROM del_probe_p44_chain c JOIN demo_warehouse w ON w."ref$" = c.ref
             WHERE c.pos = p44_pos + 1 AND w."is_deleted$";
            IF FOUND THEN
                CALL a_call_delete_obj(in_ctx, in_result, p44_next, p44_removed);
            END IF;
        END IF;
        RETURN in_result;
    END IF;
    IF in_trigger_name = 'event_probe_p42' THEN
        SELECT * INTO p42_rec FROM del_probe_p42_members WHERE ref = in_write_ctx.ref;
        IF p42_rec.pos IS NOT NULL THEN
            FOR p42_member IN
                SELECT w.* FROM del_probe_p42_members pm JOIN demo_warehouse w ON w."ref$" = pm.ref
                 WHERE w."is_deleted$"
                   AND ((p42_rec.pos = 1 AND mod(pm.pos, 2) = 0) OR (mod(p42_rec.pos, 2) = 0 AND pm.pos = p42_rec.pos + 1))
                 ORDER BY pm.pos
            LOOP
                p42_sub_res := NULL; p42_sub_res.failed := false;
                CALL a_call_delete_obj(in_ctx, p42_sub_res, p42_member, p42_removed);
                IF p42_sub_res.failed THEN
                    IF NOT (p42_rec.pos = 1 AND EXISTS (SELECT FROM del_probe_p42_members m2 WHERE m2.ref = p42_member."ref$" AND m2.refuse_after_odd)) THEN
                        in_result := p42_sub_res;
                        RETURN in_result;
                    END IF;
                END IF;
            END LOOP;
            IF p42_rec.refuse_after_odd THEN
                CALL a_log_error(in_result.msg, in_result.failed, 'P42 pair refused after child');
            END IF;
        END IF;
        RETURN in_result;
    END IF;
    IF in_trigger_name = 'event_probe_p46' THEN
        SELECT * INTO p46_rec FROM del_probe_p46_group WHERE ref = in_write_ctx.ref;
        IF p46_rec.pos IS NOT NULL THEN
            IF p46_rec.refuse THEN
                CALL a_log_error(in_result.msg, in_result.failed, 'P46 leaf refused');
                RETURN in_result;
            END IF;
            FOR p46_child IN
                SELECT w.* FROM del_probe_p46_group g JOIN demo_warehouse w ON w."ref$" = g.ref
                 WHERE w."is_deleted$"
                   AND ((p46_rec.pos = 1 AND g.pos = 2) OR (p46_rec.pos = 2 AND g.pos > 2))
                 ORDER BY g.pos
            LOOP
                CALL a_call_delete_obj(in_ctx, in_result, p46_child, p46_removed);
                IF in_result.failed OR p46_removed IS DISTINCT FROM true THEN
                    RETURN in_result;
                END IF;
                IF p46_rec.pos = 2 AND nullif(current_setting('r1.delete_ret_1', true), '') IS NOT NULL THEN
                    RAISE EXCEPTION 'POST208-46 unexpected r1.delete_ret_1 serialization payload';
                END IF;
            END LOOP;
        END IF;
        RETURN in_result;
    END IF;
    IF in_trigger_name = 'event_probe_owner_cycle' THEN
        INSERT INTO del_probe_calls VALUES ('BD', in_write_ctx.ref);
        FOR m IN SELECT * FROM del_probe_mutate WHERE on_ref = in_write_ctx.ref LOOP
            UPDATE demo_warehouse SET "version$" = "version$" + 1 WHERE "ref$" = m.bump_ref;
        END LOOP;
        FOR a IN SELECT * FROM del_probe_attach WHERE on_ref = in_write_ctx.ref LOOP
            SELECT id INTO STRICT tk_id FROM a_type_map WHERE type_name = 'demo_feature_ticket';
            SELECT "version$" INTO STRICT tk_ver FROM demo_feature_ticket WHERE "ref$" = a.ticket_ref;
            att_res := NULL; att_res.failed := false;
            CALL a_call_json_save_obj(in_ctx, att_res, tk_id,
                jsonb_build_object('-1', a.ticket_ref, '-16', tk_ver, '-2', 'ATTACHED_OUTSIDE', '-8', a.target_owner), att_saved);
            IF att_res.failed THEN
                RAISE EXCEPTION 'Attach probe failed: %', att_res.msg;
            END IF;
        END LOOP;
        FOR rst IN SELECT * FROM del_probe_restore WHERE on_ref = in_write_ctx.ref LOOP
            SELECT id INTO STRICT wh_id_v FROM a_type_map WHERE type_name = 'demo_warehouse';
            att_res := NULL; att_res.failed := false;
            CALL a_call_json_save_obj(in_ctx, att_res, wh_id_v,
                jsonb_build_object('-1', rst.restore_ref, '-2', rst.restore_code, '-3', rst.restore_code, '-9', false),
                att_saved, in_load_mode => true);
            IF att_res.failed THEN
                RAISE EXCEPTION 'Restore probe failed: %', att_res.msg;
            END IF;
        END LOOP;
        FOR mv_probe IN SELECT * FROM del_probe_movement WHERE on_ref = in_write_ctx.ref LOOP
            mv_row := NULL;
            mv_row."is_debit$" := true;
            mv_row."active$" := true;
            mv_row."rn$" := 1;
            mv_row."period$" := localtimestamp;
            mv_row."recorder$" := mv_probe.target_doc;
            mv_row."warehouse$" := mv_probe.wh_ref;
            mv_row."sku$" := mv_probe.sku_ref;
            mv_row."quantity$" := 5;
            mv_rows := ARRAY[mv_row];
            att_res := NULL; att_res.failed := false;
            CALL a_call_save_register_set(in_ctx, att_res, mv_probe.target_doc, mv_rows, 'replace', NULL, true);
            IF att_res.failed THEN
                RAISE EXCEPTION 'Movement probe failed: %', att_res.msg;
            END IF;
        END LOOP;
        RETURN in_result;
    END IF;
    RETURN del_probe_original_dispatch(in_trigger_name,in_ctx,in_result,in_write_ctx);
END;
$$;
ALTER FUNCTION a_on_delete_trigger_dispatch(text,a_ctx,a_result,a_delete_ctx) RENAME TO del_probe_original_on_delete;
CREATE FUNCTION a_on_delete_trigger_dispatch(in_trigger_name text,in_ctx a_ctx,in_result a_result,in_write_ctx a_delete_ctx)
RETURNS a_result LANGUAGE plpgsql AS $$
BEGIN
    IF in_trigger_name = 'event_probe_owner_cycle' THEN
        INSERT INTO del_probe_calls VALUES ('OD', in_write_ctx.ref);
        RETURN in_result;
    END IF;
    RETURN del_probe_original_on_delete(in_trigger_name,in_ctx,in_result,in_write_ctx);
END;
$$;
DO $administration$
DECLARE
    ctx a_ctx;
    result a_result;
    out_data jsonb;
    sku demo_sku;
    doc demo_purchase_receipt;
    folder uuid := '00000000-0000-4000-8000-110000000d7b';
    child uuid := '00000000-0000-4000-8000-120000000d7b';
    recorder uuid := '00000000-0000-4000-8000-130000000dde';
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
    SELECT d.* INTO STRICT doc FROM demo_purchase_receipt d WHERE cardinality(d."lines$")>0 LIMIT 1;
    doc."code$":='DEL-CHAIN';doc."ref$":=recorder;doc."predefined_name$":=NULL;doc."version$":=0;
    doc."posted$":=false;doc."is_deleted$":=true;doc."date$":=localtimestamp+interval '2 years';
    doc."probe$":=jsonb_populate_record(NULL::del_probe_section,jsonb_build_object('items$',jsonb_build_array(jsonb_build_object('sku$',child))));
    INSERT INTO demo_purchase_receipt SELECT doc.*;
    CALL a_call_delete_marked_objects(ctx,result,ARRAY[folder,child,recorder],true,out_data);
    IF NOT EXISTS (SELECT FROM jsonb_array_elements(out_data) x WHERE x->>'ref'=child::text AND x->>'status'='refused')
        THEN RAISE EXCEPTION 'Control predicted deletion without an authorization handler'; END IF;
    CALL a_call_delete_marked_objects(ctx,result,ARRAY[folder,child,recorder],false,out_data);
    IF NOT EXISTS (SELECT FROM jsonb_array_elements(out_data) x WHERE x->>'ref'=child::text AND x->>'status'='refused')
        OR EXISTS (SELECT FROM demo_purchase_receipt WHERE "ref$"=recorder)
        OR NOT EXISTS (SELECT FROM demo_sku WHERE "ref$"=folder) THEN RAISE EXCEPTION 'Independent refusal did not preserve dependent folder: %',out_data; END IF;
    UPDATE a_type_map SET before_delete=ARRAY['event_probe_allow_sku'] WHERE type_name='demo_sku';
    SELECT "ref$" INTO STRICT predefined FROM demo_sku WHERE nullif("predefined_name$",'') IS NOT NULL LIMIT 1;
    UPDATE demo_sku SET "is_deleted$"=true WHERE "ref$"=predefined;
    IF a_marked_candidates(ctx,ARRAY[predefined]) <> '[]'::jsonb THEN RAISE EXCEPTION 'Predefined row became a candidate'; END IF;
    CALL a_call_delete_marked_objects(ctx,result,ARRAY[folder,child,predefined],false,out_data);
    IF jsonb_array_length(out_data)<>2 OR EXISTS (SELECT FROM demo_sku WHERE "ref$" IN (folder,child))
       OR NOT EXISTS (SELECT FROM demo_sku WHERE "ref$"=predefined) THEN RAISE EXCEPTION 'Parent dependency or predefined protection failed: %',out_data; END IF;
    INSERT INTO demo_purchase_receipt SELECT doc.*;
    UPDATE a_type_map SET before_delete=ARRAY['event_demo_feat_work_entry$retain'] WHERE type_name='demo_purchase_receipt';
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

    -- POST208-05: closed marked cycle involving owner$ (owner references subordinate and subordinate.owner$ = owner)
    -- must succeed in BOTH UUID orderings (owner < sub and owner > sub), match dry-run, invoke handlers once each,
    -- and still refuse/roll back on a genuine change to another cycle member.
    ctx.real_user_ref := ctx.current_user_ref;
    ALTER TABLE demo_warehouse ADD "main_ticket$" "demo_feature_ticket$_ref";
    PERFORM pg_temp.del_field('demo_warehouse','main_ticket$','a','903','demo_feature_ticket$_ref');
    ALTER TABLE demo_feature_ticket ADD "is_deleted$" sys_bool DEFAULT false;
    PERFORM pg_temp.del_field('demo_feature_ticket','is_deleted$','s','-9','sys_bool');
    UPDATE a_type_map SET before_delete = ARRAY['event_probe_owner_cycle'], on_delete = ARRAY['event_probe_owner_cycle']
     WHERE type_name IN ('demo_warehouse', 'demo_feature_ticket');
    DECLARE
        wh_id text := (SELECT id FROM a_type_map WHERE type_name = 'demo_warehouse');
        tk_id text := (SELECT id FROM a_type_map WHERE type_name = 'demo_feature_ticket');
        wh_sfx text := right(wh_id, 4);
        tk_sfx text := right(tk_id, 4);
        pair record;
        o_ref uuid;
        s_ref uuid;
        o_code text;
        wh_tpl demo_warehouse;
    BEGIN
        SELECT * INTO STRICT wh_tpl FROM demo_warehouse WHERE NOT "is_group$" LIMIT 1;
        FOR pair IN
            SELECT * FROM (VALUES
                -- owner UUID < subordinate UUID (previously failed when owner started first and cascaded sub)
                (('00000000-0000-4000-8000-01000000' || wh_sfx)::uuid, ('00000000-0000-4000-8000-02000000' || tk_sfx)::uuid, 'CYCO1'),
                -- owner UUID > subordinate UUID
                (('00000000-0000-4000-8000-04000000' || wh_sfx)::uuid, ('00000000-0000-4000-8000-03000000' || tk_sfx)::uuid, 'CYCO2')
            ) AS v(o_id, s_id, code_val)
        LOOP
            o_ref := pair.o_id; s_ref := pair.s_id; o_code := pair.code_val;
            wh_tpl."ref$" := o_ref; wh_tpl."version$" := 0; wh_tpl."code$" := o_code; wh_tpl."description$" := o_code;
            wh_tpl."predefined_name$" := NULL; wh_tpl."is_deleted$" := true; wh_tpl."is_group$" := false;
            wh_tpl."parent$" := ('00000000-0000-0000-0000-00000000' || wh_sfx)::uuid;
            wh_tpl."main_ticket$" := s_ref;
            INSERT INTO demo_warehouse SELECT wh_tpl.*;
            INSERT INTO demo_feature_ticket ("ref$", "version$", "code$", "description$", "owner$", "is_deleted$")
                VALUES (s_ref, 0, 1, o_code || '_SUB', o_ref, true);

            CALL a_call_delete_marked_objects(ctx, result, ARRAY[o_ref, s_ref], true, out_data);
            IF jsonb_array_length(out_data) <> 2 OR EXISTS (SELECT FROM jsonb_array_elements(out_data) x WHERE x->>'status' <> 'ready') THEN
                RAISE EXCEPTION 'Owner cycle dry run must mark both ready (%): %', o_code, out_data;
            END IF;

            TRUNCATE del_probe_calls;
            CALL a_call_delete_marked_objects(ctx, result, ARRAY[o_ref, s_ref], false, out_data);
            IF jsonb_array_length(out_data) <> 2 OR EXISTS (SELECT FROM jsonb_array_elements(out_data) x WHERE x->>'status' <> 'deleted')
               OR EXISTS (SELECT FROM demo_warehouse WHERE "ref$" = o_ref)
               OR EXISTS (SELECT FROM demo_feature_ticket WHERE "ref$" = s_ref) THEN
                RAISE EXCEPTION 'Owner cycle deletion failed (%): %', o_code, out_data;
            END IF;
            IF (SELECT count(*) FROM del_probe_calls WHERE phase = 'BD' AND ref = o_ref) <> 1
               OR (SELECT count(*) FROM del_probe_calls WHERE phase = 'OD' AND ref = o_ref) <> 1
               OR (SELECT count(*) FROM del_probe_calls WHERE phase = 'BD' AND ref = s_ref) <> 1
               OR (SELECT count(*) FROM del_probe_calls WHERE phase = 'OD' AND ref = s_ref) <> 1 THEN
                RAISE EXCEPTION 'Owner cycle handlers must fire once per object (%): %',
                    o_code, (SELECT jsonb_agg(to_jsonb(c)) FROM del_probe_calls c);
            END IF;
        END LOOP;

        -- Genuine mutation of a cycle member by another member's BeforeDelete must still refuse and roll back.
        o_ref := ('00000000-0000-4000-8000-05000000' || wh_sfx)::uuid;
        s_ref := ('00000000-0000-4000-8000-06000000' || tk_sfx)::uuid;
        wh_tpl."ref$" := o_ref; wh_tpl."version$" := 0; wh_tpl."code$" := 'CYCO3'; wh_tpl."description$" := 'CYCO3';
        wh_tpl."main_ticket$" := s_ref;
        INSERT INTO demo_warehouse SELECT wh_tpl.*;
        INSERT INTO demo_feature_ticket ("ref$", "version$", "code$", "description$", "owner$", "is_deleted$")
            VALUES (s_ref, 0, 1, 'CYCO3_SUB', o_ref, true);
        INSERT INTO del_probe_mutate VALUES (s_ref, o_ref);
        CALL a_call_delete_marked_objects(ctx, result, ARRAY[o_ref, s_ref], false, out_data);
        DELETE FROM del_probe_mutate;
        IF EXISTS (SELECT FROM jsonb_array_elements(out_data) x WHERE x->>'status' <> 'refused' OR x->>'reason' NOT LIKE '%cycle changed%')
           OR NOT EXISTS (SELECT FROM demo_warehouse WHERE "ref$" = o_ref)
           OR NOT EXISTS (SELECT FROM demo_feature_ticket WHERE "ref$" = s_ref) THEN
            RAISE EXCEPTION 'Mutated cycle member must refuse and roll back atomically: %', out_data;
        END IF;

        -- Closed parent$ cycle (historical load-mode cycle A.parent$=B, B.parent$=A) where A cascades B directly:
        -- must succeed with single handler invocation per object, and roll back if A's BeforeDelete mutates B.
        DECLARE
            p_a uuid := ('00000000-0000-4000-8000-07000000' || wh_sfx)::uuid;
            p_b uuid := ('00000000-0000-4000-8000-08000000' || wh_sfx)::uuid;
        BEGIN
            wh_tpl."main_ticket$" := NULL; wh_tpl."is_group$" := true;
            wh_tpl."ref$" := p_a; wh_tpl."version$" := 0; wh_tpl."code$" := 'CYCP1A'; wh_tpl."description$" := 'CYCP1A'; wh_tpl."parent$" := p_b;
            INSERT INTO demo_warehouse SELECT wh_tpl.*;
            wh_tpl."ref$" := p_b; wh_tpl."version$" := 0; wh_tpl."code$" := 'CYCP1B'; wh_tpl."description$" := 'CYCP1B'; wh_tpl."parent$" := p_a;
            INSERT INTO demo_warehouse SELECT wh_tpl.*;

            TRUNCATE del_probe_calls;
            CALL a_call_delete_marked_objects(ctx, result, ARRAY[p_a, p_b], false, out_data);
            IF jsonb_array_length(out_data) <> 2 OR EXISTS (SELECT FROM jsonb_array_elements(out_data) x WHERE x->>'status' <> 'deleted')
               OR EXISTS (SELECT FROM demo_warehouse WHERE "ref$" IN (p_a, p_b)) THEN
                RAISE EXCEPTION 'Cascaded parent cycle deletion failed: %', out_data;
            END IF;
            IF (SELECT count(*) FROM del_probe_calls WHERE phase = 'BD' AND ref = p_a) <> 1
               OR (SELECT count(*) FROM del_probe_calls WHERE phase = 'OD' AND ref = p_a) <> 1
               OR (SELECT count(*) FROM del_probe_calls WHERE phase = 'BD' AND ref = p_b) <> 1
               OR (SELECT count(*) FROM del_probe_calls WHERE phase = 'OD' AND ref = p_b) <> 1 THEN
                RAISE EXCEPTION 'Cascaded parent cycle handlers must fire once per object: %',
                    (SELECT jsonb_agg(to_jsonb(c)) FROM del_probe_calls c);
            END IF;

            -- Re-insert and mutate p_b during p_a's BeforeDelete before cascade visits p_b: must refuse and roll back both.
            wh_tpl."ref$" := p_a; wh_tpl."version$" := 0; wh_tpl."code$" := 'CYCP2A'; wh_tpl."description$" := 'CYCP2A'; wh_tpl."parent$" := p_b;
            INSERT INTO demo_warehouse SELECT wh_tpl.*;
            wh_tpl."ref$" := p_b; wh_tpl."version$" := 0; wh_tpl."code$" := 'CYCP2B'; wh_tpl."description$" := 'CYCP2B'; wh_tpl."parent$" := p_a;
            INSERT INTO demo_warehouse SELECT wh_tpl.*;
            INSERT INTO del_probe_mutate VALUES (p_a, p_b);
            CALL a_call_delete_marked_objects(ctx, result, ARRAY[p_a, p_b], false, out_data);
            DELETE FROM del_probe_mutate;
            IF EXISTS (SELECT FROM jsonb_array_elements(out_data) x WHERE x->>'status' <> 'refused' OR x->>'reason' NOT LIKE '%cycle changed%')
               OR (SELECT count(*) FROM demo_warehouse WHERE "ref$" IN (p_a, p_b)) <> 2 THEN
                RAISE EXCEPTION 'Mutated cascaded cycle member must refuse and roll back atomically: %', out_data;
            END IF;
        END;

        -- POST208-16: marked deletion service must NOT cascade to objects outside the confirmed marked set.
        -- Test BOTH single selection (is_cycle=false) AND closed marked cycle (is_cycle=true) when BeforeDelete
        -- reassigns an unmarked ticket from owner B to deleting owner A: must refuse and roll back the side effect.
        DECLARE
            wh_a uuid := ('00000000-0000-4000-8000-09000000' || wh_sfx)::uuid;
            wh_b uuid := ('00000000-0000-4000-8000-0a000000' || wh_sfx)::uuid;
            unmarked_tk uuid := ('00000000-0000-4000-8000-0b000000' || tk_sfx)::uuid;
            cyc_sub uuid := ('00000000-0000-4000-8000-0c000000' || tk_sfx)::uuid;
        BEGIN
            wh_tpl."is_group$" := false; wh_tpl."main_ticket$" := NULL;
            wh_tpl."parent$" := ('00000000-0000-0000-0000-00000000' || wh_sfx)::uuid;
            wh_tpl."ref$" := wh_a; wh_tpl."version$" := 0; wh_tpl."code$" := 'P16A'; wh_tpl."description$" := 'P16A'; wh_tpl."is_deleted$" := true;
            INSERT INTO demo_warehouse SELECT wh_tpl.*;
            wh_tpl."ref$" := wh_b; wh_tpl."version$" := 0; wh_tpl."code$" := 'P16B'; wh_tpl."description$" := 'P16B'; wh_tpl."is_deleted$" := false;
            INSERT INTO demo_warehouse SELECT wh_tpl.*;
            INSERT INTO demo_feature_ticket ("ref$", "version$", "code$", "description$", "owner$", "is_deleted$")
                VALUES (unmarked_tk, 0, 1, 'P16_UNMARKED_TK', wh_b, false);

            -- 16a. Single selection: dry-run marks wh_a ready; BeforeDelete attaches unmarked_tk to wh_a -> refuse + rollback.
            CALL a_call_delete_marked_objects(ctx, result, ARRAY[wh_a], true, out_data);
            IF jsonb_array_length(out_data) <> 1 OR out_data#>>'{0,status}' <> 'ready' THEN
                RAISE EXCEPTION 'Single marked owner dry run must return ready: %', out_data;
            END IF;
            INSERT INTO del_probe_attach VALUES (wh_a, unmarked_tk, wh_a);
            CALL a_call_delete_marked_objects(ctx, result, ARRAY[wh_a], false, out_data);
            DELETE FROM del_probe_attach;
            IF jsonb_array_length(out_data) <> 1
               OR out_data#>>'{0,status}' <> 'refused'
               OR out_data#>>'{0,reason}' NOT LIKE '%outside the confirmed marked set%'
               OR NOT EXISTS (SELECT FROM demo_warehouse WHERE "ref$" = wh_a)
               OR NOT EXISTS (SELECT FROM demo_feature_ticket WHERE "ref$" = unmarked_tk AND "owner$" = wh_b AND "description$" = 'P16_UNMARKED_TK') THEN
                RAISE EXCEPTION 'Single marked deletion must refuse and roll back out-of-set cascade: %', out_data;
            END IF;

            -- 16b. Closed marked cycle [wh_a, cyc_sub]: BeforeDelete on wh_a attaches unmarked_tk to wh_a -> refuse + roll back all.
            UPDATE demo_warehouse SET "main_ticket$" = cyc_sub WHERE "ref$" = wh_a;
            INSERT INTO demo_feature_ticket ("ref$", "version$", "code$", "description$", "owner$", "is_deleted$")
                VALUES (cyc_sub, 0, 1, 'P16_CYC_SUB', wh_a, true);
            INSERT INTO del_probe_attach VALUES (wh_a, unmarked_tk, wh_a);
            CALL a_call_delete_marked_objects(ctx, result, ARRAY[wh_a, cyc_sub], false, out_data);
            DELETE FROM del_probe_attach;
            IF jsonb_array_length(out_data) <> 2
               OR EXISTS (SELECT FROM jsonb_array_elements(out_data) x WHERE x->>'status' <> 'refused' OR x->>'reason' NOT LIKE '%outside the confirmed marked set%')
               OR NOT EXISTS (SELECT FROM demo_warehouse WHERE "ref$" = wh_a)
               OR NOT EXISTS (SELECT FROM demo_feature_ticket WHERE "ref$" = cyc_sub AND "owner$" = wh_a)
               OR NOT EXISTS (SELECT FROM demo_feature_ticket WHERE "ref$" = unmarked_tk AND "owner$" = wh_b AND "description$" = 'P16_UNMARKED_TK') THEN
                RAISE EXCEPTION 'Cycle marked deletion must refuse and roll back out-of-set cascade: %', out_data;
            END IF;
        END;

        -- POST208-25: batch marked deletion must ensure every final 'deleted' UUID is physically absent
        -- across the entire command and emit Delete audit strictly matching final deleted rows.
        DECLARE
            p25_w1 uuid := ('00000000-0000-4000-8000-0d000000' || wh_sfx)::uuid;
            p25_w2 uuid := ('00000000-0000-4000-8000-0e000000' || wh_sfx)::uuid;
            p25_c1 uuid := ('00000000-0000-4000-8000-0f000000' || wh_sfx)::uuid;
            p25_c2 uuid := ('00000000-0000-4000-8000-10000000' || wh_sfx)::uuid;
            p25_w0 uuid := ('00000000-0000-4000-8000-11000000' || wh_sfx)::uuid;
        BEGIN
            wh_tpl."is_group$" := false; wh_tpl."main_ticket$" := NULL;
            wh_tpl."parent$" := ('00000000-0000-0000-0000-00000000' || wh_sfx)::uuid;
            wh_tpl."is_deleted$" := true; wh_tpl."version$" := 0;
            wh_tpl."ref$" := p25_w1; wh_tpl."code$" := 'P25W1'; wh_tpl."description$" := 'P25W1';
            INSERT INTO demo_warehouse SELECT wh_tpl.*;
            wh_tpl."ref$" := p25_w2; wh_tpl."code$" := 'P25W2'; wh_tpl."description$" := 'P25W2';
            INSERT INTO demo_warehouse SELECT wh_tpl.*;

            -- Dry-run marks both independent roots ready.
            CALL a_call_delete_marked_objects(ctx, result, ARRAY[p25_w1, p25_w2], true, out_data);
            IF jsonb_array_length(out_data) <> 2
               OR EXISTS (SELECT FROM jsonb_array_elements(out_data) x WHERE x->>'status' <> 'ready') THEN
                RAISE EXCEPTION 'POST208-25 dry run must mark both roots ready: %', out_data;
            END IF;

            -- BeforeDelete on p25_w2 recreates already-deleted p25_w1 via a_call_json_save_obj(..., in_load_mode => true).
            -- p25_w2 must be refused and rolled back (undoing p25_w1 recreation), p25_w1 remains deleted + absent,
            -- and Delete audit is emitted ONLY for p25_w1.
            INSERT INTO del_probe_restore VALUES (p25_w2, p25_w1, 'P25W1R');
            TRUNCATE del_probe_audit;
            CALL a_call_delete_marked_objects(ctx, result, ARRAY[p25_w1, p25_w2], false, out_data);
            DELETE FROM del_probe_restore;
            IF jsonb_array_length(out_data) <> 2
               OR NOT EXISTS (SELECT FROM jsonb_array_elements(out_data) x WHERE x->>'ref' = p25_w1::text AND x->>'status' = 'deleted')
               OR NOT EXISTS (SELECT FROM jsonb_array_elements(out_data) x WHERE x->>'ref' = p25_w2::text AND x->>'status' = 'refused' AND x->>'reason' LIKE '%recreated a deleted object%')
               OR EXISTS (SELECT FROM demo_warehouse WHERE "ref$" = p25_w1)
               OR NOT EXISTS (SELECT FROM demo_warehouse WHERE "ref$" = p25_w2)
               OR (SELECT count(*) FROM del_probe_audit WHERE event = '_$Data$_.Delete') <> 1
               OR NOT EXISTS (SELECT FROM del_probe_audit WHERE event = '_$Data$_.Delete' AND object_ref = p25_w1) THEN
                RAISE EXCEPTION 'POST208-25 batch recreation by second root must refuse root 2, keep root 1 absent, and audit only root 1: % (audit=%)',
                    out_data, (SELECT jsonb_agg(to_jsonb(a)) FROM del_probe_audit a);
            END IF;

            -- Control deletion of p25_w2 without restore must succeed cleanly with 1 Delete audit notice.
            TRUNCATE del_probe_audit;
            CALL a_call_delete_marked_objects(ctx, result, ARRAY[p25_w2], false, out_data);
            IF jsonb_array_length(out_data) <> 1
               OR out_data#>>'{0,status}' <> 'deleted'
               OR EXISTS (SELECT FROM demo_warehouse WHERE "ref$" = p25_w2)
               OR (SELECT count(*) FROM del_probe_audit WHERE event = '_$Data$_.Delete' AND object_ref = p25_w2) <> 1 THEN
                RAISE EXCEPTION 'POST208-25 control deletion without recreation failed: %', out_data;
            END IF;

            -- Cycle batch: independent root p25_w0 deleted first, then cycle [p25_c1, p25_c2] tries to recreate p25_w0.
            -- Cycle must refuse and roll back completely with 0 audit notices for cycle members while p25_w0 stays deleted.
            wh_tpl."ref$" := p25_w0; wh_tpl."code$" := 'P25W0'; wh_tpl."description$" := 'P25W0';
            wh_tpl."is_group$" := false; wh_tpl."parent$" := ('00000000-0000-0000-0000-00000000' || wh_sfx)::uuid;
            INSERT INTO demo_warehouse SELECT wh_tpl.*;
            wh_tpl."is_group$" := true;
            wh_tpl."ref$" := p25_c1; wh_tpl."code$" := 'P25C1'; wh_tpl."description$" := 'P25C1'; wh_tpl."parent$" := p25_c2;
            INSERT INTO demo_warehouse SELECT wh_tpl.*;
            wh_tpl."ref$" := p25_c2; wh_tpl."code$" := 'P25C2'; wh_tpl."description$" := 'P25C2'; wh_tpl."parent$" := p25_c1;
            INSERT INTO demo_warehouse SELECT wh_tpl.*;
            INSERT INTO del_probe_restore VALUES (p25_c2, p25_w0, 'P25W0R');
            TRUNCATE del_probe_audit;
            CALL a_call_delete_marked_objects(ctx, result, ARRAY[p25_w0, p25_c1, p25_c2], false, out_data);
            DELETE FROM del_probe_restore;
            IF jsonb_array_length(out_data) <> 3
               OR NOT EXISTS (SELECT FROM jsonb_array_elements(out_data) x WHERE x->>'ref' = p25_w0::text AND x->>'status' = 'deleted')
               OR (SELECT count(*) FROM jsonb_array_elements(out_data) x WHERE x->>'ref' IN (p25_c1::text, p25_c2::text) AND x->>'status' = 'refused') <> 2
               OR EXISTS (SELECT FROM demo_warehouse WHERE "ref$" = p25_w0)
               OR (SELECT count(*) FROM demo_warehouse WHERE "ref$" IN (p25_c1, p25_c2)) <> 2
               OR (SELECT count(*) FROM del_probe_audit WHERE event = '_$Data$_.Delete') <> 1
               OR NOT EXISTS (SELECT FROM del_probe_audit WHERE event = '_$Data$_.Delete' AND object_ref = p25_w0) THEN
                RAISE EXCEPTION 'POST208-25 cycle recreating earlier deleted root must roll back cycle and audit only p25_w0: % (audit=%)',
                    out_data, (SELECT jsonb_agg(to_jsonb(a)) FROM del_probe_audit a);
            END IF;
        END;

        -- POST208-29 & POST208-33: verify linear O(N) table scan scaling AND linear O(N) done_rel tuple
        -- reads on N=8, 16, 32 independent demo_purchase_receipt roots while preserving culprit refusal
        -- when a later root writes movements for an earlier deleted recorder.
        DECLARE
            doc_sfx text := (SELECT right(id, 4) FROM a_type_map WHERE type_name = 'demo_purchase_receipt' AND t_typ = 't');
            doc_tpl demo_purchase_receipt;
            orig_doc_bd text[];
            mv_wh uuid;
            mv_sku uuid;
            p29_d1 uuid := ('00000000-0000-4000-8000-21000000' || doc_sfx)::uuid;
            p29_d2 uuid := ('00000000-0000-4000-8000-22000000' || doc_sfx)::uuid;
            batch8 uuid[] := '{}';
            batch16 uuid[] := '{}';
            batch32 uuid[] := '{}';
            i integer;
            ref_i uuid;
            doc_oid oid := 'demo_purchase_receipt'::regclass;
            stock_oid oid := 'demo_sku_stock'::regclass;
            doc_scans_before bigint;
            stock_scans_before bigint;
            doc_scans_8 bigint;
            stock_scans_8 bigint;
            done_tot_8 bigint;
            audit_tot_8 bigint;
            audit_sc_8 bigint;
            doc_scans_16 bigint;
            stock_scans_16 bigint;
            done_tot_16 bigint;
            audit_tot_16 bigint;
            audit_sc_16 bigint;
            doc_scans_32 bigint;
            stock_scans_32 bigint;
            done_tot_32 bigint;
            audit_tot_32 bigint;
            audit_sc_32 bigint;
        BEGIN
            SELECT before_delete INTO STRICT orig_doc_bd FROM a_type_map WHERE type_name = 'demo_purchase_receipt' AND t_typ = 't';
            UPDATE a_type_map SET before_delete = ARRAY['event_probe_owner_cycle'] WHERE type_name = 'demo_purchase_receipt' AND t_typ = 't';
            SELECT ref$ INTO STRICT mv_wh FROM demo_warehouse WHERE NOT coalesce(is_group$, false) ORDER BY ref$ LIMIT 1;
            SELECT ref$ INTO STRICT mv_sku FROM demo_sku WHERE NOT coalesce(is_group$, false) ORDER BY ref$ LIMIT 1;
            SELECT d.* INTO STRICT doc_tpl FROM demo_purchase_receipt d LIMIT 1;
            doc_tpl."posted$" := false; doc_tpl."is_deleted$" := true; doc_tpl."version$" := 0;
            doc_tpl."predefined_name$" := NULL; doc_tpl."date$" := localtimestamp + interval '3 years';
            doc_tpl."probe$" := NULL; doc_tpl."tree$" := NULL;

            -- 29a. Rogue load-mode movement for earlier deleted D1 written inside D2's BeforeDelete must refuse D2 only.
            doc_tpl."ref$" := p29_d1; doc_tpl."code$" := 'P29-D1'; INSERT INTO demo_purchase_receipt SELECT doc_tpl.*;
            doc_tpl."ref$" := p29_d2; doc_tpl."code$" := 'P29-D2'; INSERT INTO demo_purchase_receipt SELECT doc_tpl.*;
            INSERT INTO del_probe_movement VALUES (p29_d2, p29_d1, mv_wh, mv_sku);
            TRUNCATE del_probe_audit;
            CALL a_call_delete_marked_objects(ctx, result, ARRAY[p29_d1, p29_d2], false, out_data);
            DELETE FROM del_probe_movement;
            IF jsonb_array_length(out_data) <> 2
               OR NOT EXISTS (SELECT FROM jsonb_array_elements(out_data) x WHERE x->>'ref' = p29_d1::text AND x->>'status' = 'deleted')
               OR NOT EXISTS (SELECT FROM jsonb_array_elements(out_data) x WHERE x->>'ref' = p29_d2::text AND x->>'status' = 'refused' AND x->>'reason' LIKE '%register movements for a deleted recorder%')
               OR EXISTS (SELECT FROM demo_purchase_receipt WHERE "ref$" = p29_d1)
               OR NOT EXISTS (SELECT FROM demo_purchase_receipt WHERE "ref$" = p29_d2)
               OR EXISTS (SELECT FROM demo_sku_stock WHERE "recorder$" = p29_d1)
               OR (SELECT count(*) FROM del_probe_audit WHERE event = '_$Data$_.Delete') <> 1
               OR NOT EXISTS (SELECT FROM del_probe_audit WHERE event = '_$Data$_.Delete' AND object_ref = p29_d1) THEN
                RAISE EXCEPTION 'POST208-29 rogue movement for earlier deleted recorder must refuse culprit root only: %', out_data;
            END IF;
            DELETE FROM demo_purchase_receipt WHERE "ref$" = p29_d2;

            -- 29b. Measure total table+index scans, done_rel tuple reads, and audit queue reads for
            --      N=8, N=16, and N=32 independent marked documents (all metrics must scale linearly, not O(N^2)).
            FOR i IN 1..8 LOOP
                ref_i := ('00000000-0000-4000-8000-' || lpad((30 + i)::text, 8, '0') || doc_sfx)::uuid;
                doc_tpl."ref$" := ref_i; doc_tpl."code$" := 'P29-8-' || i;
                INSERT INTO demo_purchase_receipt SELECT doc_tpl.*;
                batch8 := array_append(batch8, ref_i);
            END LOOP;
            TRUNCATE del_probe_audit;
            TRUNCATE del_probe_done_stats;
            UPDATE del_probe_measure_done SET active = true, target_events = 8, seen_events = 0;
            SELECT pg_stat_get_xact_numscans(doc_oid) + coalesce((SELECT sum(pg_stat_get_xact_numscans(idx.indexrelid)) FROM pg_index idx WHERE idx.indrelid = doc_oid), 0),
                   pg_stat_get_xact_numscans(stock_oid) + coalesce((SELECT sum(pg_stat_get_xact_numscans(idx.indexrelid)) FROM pg_index idx WHERE idx.indrelid = stock_oid), 0)
              INTO doc_scans_before, stock_scans_before;
            CALL a_call_delete_marked_objects(ctx, result, batch8, false, out_data);
            SELECT (pg_stat_get_xact_numscans(doc_oid) + coalesce((SELECT sum(pg_stat_get_xact_numscans(idx.indexrelid)) FROM pg_index idx WHERE idx.indrelid = doc_oid), 0)) - doc_scans_before,
                   (pg_stat_get_xact_numscans(stock_oid) + coalesce((SELECT sum(pg_stat_get_xact_numscans(idx.indexrelid)) FROM pg_index idx WHERE idx.indrelid = stock_oid), 0)) - stock_scans_before
              INTO doc_scans_8, stock_scans_8;
            SELECT done_total, audit_total, audit_scans INTO STRICT done_tot_8, audit_tot_8, audit_sc_8 FROM del_probe_done_stats;
            IF jsonb_array_length(out_data) <> 8
               OR EXISTS (SELECT FROM jsonb_array_elements(out_data) x WHERE x->>'status' <> 'deleted')
               OR EXISTS (SELECT FROM demo_purchase_receipt WHERE "ref$" = ANY(batch8))
               OR (SELECT count(*) FROM del_probe_audit WHERE event = '_$Data$_.Delete') <> 8 THEN
                RAISE EXCEPTION 'POST208-29 N=8 batch deletion failed: %', out_data;
            END IF;

            FOR i IN 1..16 LOOP
                ref_i := ('00000000-0000-4000-8000-' || lpad((50 + i)::text, 8, '0') || doc_sfx)::uuid;
                doc_tpl."ref$" := ref_i; doc_tpl."code$" := 'P29-16-' || i;
                INSERT INTO demo_purchase_receipt SELECT doc_tpl.*;
                batch16 := array_append(batch16, ref_i);
            END LOOP;
            TRUNCATE del_probe_audit;
            TRUNCATE del_probe_done_stats;
            UPDATE del_probe_measure_done SET active = true, target_events = 16, seen_events = 0;
            SELECT pg_stat_get_xact_numscans(doc_oid) + coalesce((SELECT sum(pg_stat_get_xact_numscans(idx.indexrelid)) FROM pg_index idx WHERE idx.indrelid = doc_oid), 0),
                   pg_stat_get_xact_numscans(stock_oid) + coalesce((SELECT sum(pg_stat_get_xact_numscans(idx.indexrelid)) FROM pg_index idx WHERE idx.indrelid = stock_oid), 0)
              INTO doc_scans_before, stock_scans_before;
            CALL a_call_delete_marked_objects(ctx, result, batch16, false, out_data);
            SELECT (pg_stat_get_xact_numscans(doc_oid) + coalesce((SELECT sum(pg_stat_get_xact_numscans(idx.indexrelid)) FROM pg_index idx WHERE idx.indrelid = doc_oid), 0)) - doc_scans_before,
                   (pg_stat_get_xact_numscans(stock_oid) + coalesce((SELECT sum(pg_stat_get_xact_numscans(idx.indexrelid)) FROM pg_index idx WHERE idx.indrelid = stock_oid), 0)) - stock_scans_before
              INTO doc_scans_16, stock_scans_16;
            SELECT done_total, audit_total, audit_scans INTO STRICT done_tot_16, audit_tot_16, audit_sc_16 FROM del_probe_done_stats;
            IF jsonb_array_length(out_data) <> 16
               OR EXISTS (SELECT FROM jsonb_array_elements(out_data) x WHERE x->>'status' <> 'deleted')
               OR EXISTS (SELECT FROM demo_purchase_receipt WHERE "ref$" = ANY(batch16))
               OR (SELECT count(*) FROM del_probe_audit WHERE event = '_$Data$_.Delete') <> 16 THEN
                RAISE EXCEPTION 'POST208-29 N=16 batch deletion failed: %', out_data;
            END IF;

            FOR i IN 1..32 LOOP
                ref_i := ('00000000-0000-4000-8000-' || lpad((100 + i)::text, 8, '0') || doc_sfx)::uuid;
                doc_tpl."ref$" := ref_i; doc_tpl."code$" := 'P29-32-' || i;
                INSERT INTO demo_purchase_receipt SELECT doc_tpl.*;
                batch32 := array_append(batch32, ref_i);
            END LOOP;
            TRUNCATE del_probe_audit;
            TRUNCATE del_probe_done_stats;
            UPDATE del_probe_measure_done SET active = true, target_events = 32, seen_events = 0;
            SELECT pg_stat_get_xact_numscans(doc_oid) + coalesce((SELECT sum(pg_stat_get_xact_numscans(idx.indexrelid)) FROM pg_index idx WHERE idx.indrelid = doc_oid), 0),
                   pg_stat_get_xact_numscans(stock_oid) + coalesce((SELECT sum(pg_stat_get_xact_numscans(idx.indexrelid)) FROM pg_index idx WHERE idx.indrelid = stock_oid), 0)
              INTO doc_scans_before, stock_scans_before;
            CALL a_call_delete_marked_objects(ctx, result, batch32, false, out_data);
            SELECT (pg_stat_get_xact_numscans(doc_oid) + coalesce((SELECT sum(pg_stat_get_xact_numscans(idx.indexrelid)) FROM pg_index idx WHERE idx.indrelid = doc_oid), 0)) - doc_scans_before,
                   (pg_stat_get_xact_numscans(stock_oid) + coalesce((SELECT sum(pg_stat_get_xact_numscans(idx.indexrelid)) FROM pg_index idx WHERE idx.indrelid = stock_oid), 0)) - stock_scans_before
              INTO doc_scans_32, stock_scans_32;
            SELECT done_total, audit_total, audit_scans INTO STRICT done_tot_32, audit_tot_32, audit_sc_32 FROM del_probe_done_stats;
            IF jsonb_array_length(out_data) <> 32
               OR EXISTS (SELECT FROM jsonb_array_elements(out_data) x WHERE x->>'status' <> 'deleted')
               OR EXISTS (SELECT FROM demo_purchase_receipt WHERE "ref$" = ANY(batch32))
               OR (SELECT count(*) FROM del_probe_audit WHERE event = '_$Data$_.Delete') <> 32 THEN
                RAISE EXCEPTION 'POST208-33 N=32 batch deletion failed: %', out_data;
            END IF;

            UPDATE del_probe_measure_done SET active = false, target_events = 0, seen_events = 0;
            IF doc_scans_8 <= 0 OR stock_scans_8 <= 0 OR done_tot_8 <= 0 OR audit_tot_8 <= 0 OR audit_sc_8 > 2
               OR doc_scans_16 > 2 * doc_scans_8 OR doc_scans_32 > 2 * doc_scans_16
               OR stock_scans_16 > 2 * stock_scans_8 OR stock_scans_32 > 2 * stock_scans_16
               OR done_tot_16 > 2 * done_tot_8 OR done_tot_32 > 2 * done_tot_16
               OR audit_tot_16 > 2 * audit_tot_8 OR audit_tot_32 > 2 * audit_tot_16
               OR audit_sc_16 <> audit_sc_8 OR audit_sc_32 <> audit_sc_8 THEN
                RAISE EXCEPTION 'POST208-29/33/37 batch deletion did not scale linearly: doc(8=% 16=% 32=%), stock(8=% 16=% 32=%), done_rel(8=% 16=% 32=%), audit(8=%/% 16=%/% 32=%/%)',
                    doc_scans_8, doc_scans_16, doc_scans_32,
                    stock_scans_8, stock_scans_16, stock_scans_32,
                    done_tot_8, done_tot_16, done_tot_32,
                    audit_tot_8, audit_sc_8, audit_tot_16, audit_sc_16, audit_tot_32, audit_sc_32;
            END IF;
            UPDATE a_type_map SET before_delete = orig_doc_bd WHERE type_name = 'demo_purchase_receipt' AND t_typ = 't';
        END;

        -- POST208-40: nested a_call_delete_marked_objects must inherit the outer confirmed scope & initial versions
        -- (blocking BeforeDelete on mutated B and on unselected X just like nested a_call_delete_obj).
        DECLARE
            orig_wh_bd text[];
            wh_type_id text := (SELECT id FROM a_type_map WHERE type_name = 'demo_warehouse' AND t_typ = 't');
            p40_saved jsonb;
            p40_reply jsonb;
            p40_refs uuid[];
            p40_outside uuid;
            p40_mode_name text;
            p40_reason text;
            p40_stale bigint;
            p40_curr bigint;
            p40_out_calls bigint;
            lbl text;
        BEGIN
            SELECT before_delete INTO STRICT orig_wh_bd FROM a_type_map WHERE type_name = 'demo_warehouse' AND t_typ = 't';
            UPDATE a_type_map SET before_delete = ARRAY['event_probe_p40'] WHERE type_name = 'demo_warehouse' AND t_typ = 't';
            TRUNCATE del_probe_p40_items;
            FOREACH lbl IN ARRAY ARRAY['A', 'B'] LOOP
                result := NULL; result.failed := false;
                CALL a_call_json_save_obj(ctx, result, wh_type_id,
                    jsonb_build_object('-2', 'P40_' || lbl, '-3', 'P40' || lbl, '-9', true), p40_saved);
                IF result.failed THEN RAISE EXCEPTION 'P40 setup failed: %', result.msg; END IF;
                INSERT INTO del_probe_p40_items SELECT lbl, "ref$", "version$" FROM demo_warehouse WHERE "ref$" = (p40_saved ->> '-1')::uuid;
                PERFORM pg_sleep(0.003);
            END LOOP;
            result := NULL; result.failed := false;
            CALL a_call_json_save_obj(ctx, result, wh_type_id, '{"-2":"P40_OUT","-3":"P40X","-9":true}', p40_saved);
            IF result.failed THEN RAISE EXCEPTION 'P40 outside setup failed: %', result.msg; END IF;
            p40_outside := (p40_saved ->> '-1')::uuid;
            SELECT array_agg(ref ORDER BY ref) INTO p40_refs FROM del_probe_p40_items;

            FOREACH p40_mode_name IN ARRAY ARRAY['direct', 'batch'] LOOP
                TRUNCATE del_probe_p40_mode;
                INSERT INTO del_probe_p40_mode VALUES (p40_mode_name, NULL);
                ALTER SEQUENCE pg_temp.del_probe_p40_stale RESTART WITH 1;
                ALTER SEQUENCE pg_temp.del_probe_p40_current RESTART WITH 1;
                result := NULL; result.failed := false;
                CALL a_call_www_reference_tools(ctx, result, jsonb_build_object('action', 'delete', 'selected', p40_refs), p40_reply);
                SELECT j ->> 'reason' INTO p40_reason FROM jsonb_array_elements(p40_reply -> 'data') j WHERE j ->> 'ref' = p40_refs[1]::text;
                SELECT CASE WHEN is_called THEN last_value ELSE 0 END INTO p40_stale FROM pg_temp.del_probe_p40_stale;
                SELECT CASE WHEN is_called THEN last_value ELSE 0 END INTO p40_curr FROM pg_temp.del_probe_p40_current;
                IF result.failed OR p40_stale <> 0 OR p40_curr <> 1
                   OR p40_reason IS DISTINCT FROM 'A selected marked object changed before nested deletion'
                   OR (SELECT count(*) FROM demo_warehouse w JOIN del_probe_p40_items i ON i.ref = w."ref$" WHERE w."version$" = i.initial_version AND w."is_deleted$") <> 2 THEN
                    RAISE EXCEPTION 'POST208-40 (%) failed: stale=%, curr=%, reason=%, reply=%',
                        p40_mode_name, p40_stale, p40_curr, p40_reason, p40_reply;
                END IF;
            END LOOP;

            -- Nested batch call targeting an unselected marked warehouse X must refuse before BeforeDelete(X).
            TRUNCATE del_probe_p40_mode;
            INSERT INTO del_probe_p40_mode VALUES ('outside_batch', p40_outside);
            ALTER SEQUENCE pg_temp.del_probe_p40_outside RESTART WITH 1;
            result := NULL; result.failed := false;
            CALL a_call_www_reference_tools(ctx, result, jsonb_build_object('action', 'delete', 'selected', p40_refs), p40_reply);
            SELECT j ->> 'reason' INTO p40_reason FROM jsonb_array_elements(p40_reply -> 'data') j WHERE j ->> 'ref' = p40_refs[1]::text;
            SELECT CASE WHEN is_called THEN last_value ELSE 0 END INTO p40_out_calls FROM pg_temp.del_probe_p40_outside;
            IF result.failed OR p40_out_calls <> 0
               OR p40_reason IS DISTINCT FROM 'Cascade deletion reached an object outside the confirmed marked set'
               OR NOT EXISTS (SELECT FROM demo_warehouse WHERE "ref$" = p40_outside) THEN
                RAISE EXCEPTION 'POST208-40 outside nested batch failed: calls=%, reason=%, reply=%', p40_out_calls, p40_reason, p40_reply;
            END IF;
            DELETE FROM demo_warehouse WHERE "ref$" = ANY(p40_refs) OR "ref$" = p40_outside;
            UPDATE a_type_map SET before_delete = orig_wh_bd WHERE type_name = 'demo_warehouse' AND t_typ = 't';
        END;

        -- POST208-41: when a descendant BeforeDelete mutates its active deleting parent's version$,
        -- only the failing root/group must refuse & roll back while earlier independent D stays deleted.
        DECLARE
            orig_wh_bd text[];
            wh_type_id text := (SELECT id FROM a_type_map WHERE type_name = 'demo_warehouse' AND t_typ = 't');
            p41_saved jsonb;
            p41_fields jsonb;
            p41_refs uuid[];
            p41_reply jsonb;
            p41_statuses jsonb;
            lbl text;
            run_kind text;
        BEGIN
            SELECT before_delete INTO STRICT orig_wh_bd FROM a_type_map WHERE type_name = 'demo_warehouse' AND t_typ = 't';
            UPDATE a_type_map SET before_delete = ARRAY['event_probe_p41'] WHERE type_name = 'demo_warehouse' AND t_typ = 't';
            FOREACH run_kind IN ARRAY ARRAY['update', 'control'] LOOP
                TRUNCATE del_probe_p41_items;
                TRUNCATE del_probe_p41_opts;
                INSERT INTO del_probe_p41_opts VALUES (run_kind = 'update');
                FOREACH lbl IN ARRAY ARRAY['D', 'A', 'B', 'C'] LOOP
                    p41_fields := jsonb_build_object('-2', 'P41_' || run_kind || '_' || lbl, '-3', 'P41' || left(run_kind, 1) || lbl, '-7', true, '-9', true);
                    IF lbl = 'C' THEN
                        p41_fields := p41_fields || jsonb_build_object('-6', (SELECT ref FROM del_probe_p41_items WHERE label = 'B'));
                    END IF;
                    result := NULL; result.failed := false;
                    CALL a_call_json_save_obj(ctx, result, wh_type_id, p41_fields, p41_saved);
                    IF result.failed THEN RAISE EXCEPTION 'P41 setup failed: %', result.msg; END IF;
                    INSERT INTO del_probe_p41_items VALUES (lbl, (p41_saved ->> '-1')::uuid);
                    PERFORM pg_sleep(0.003);
                END LOOP;
                SELECT array_agg(ref ORDER BY ref) INTO p41_refs FROM del_probe_p41_items;
                TRUNCATE del_probe_audit;
                result := NULL; result.failed := false;
                CALL a_call_www_reference_tools(ctx, result, jsonb_build_object('action', 'delete', 'selected', p41_refs), p41_reply);
                IF result.failed THEN RAISE EXCEPTION 'POST208-41 (%) unexpectedly failed: %', run_kind, result.msg; END IF;
                SELECT jsonb_object_agg(i.label, j ->> 'status') INTO p41_statuses
                  FROM jsonb_array_elements(p41_reply -> 'data') j JOIN del_probe_p41_items i ON i.ref = (j ->> 'ref')::uuid;
                IF run_kind = 'update' THEN
                    IF p41_statuses IS DISTINCT FROM '{"A":"refused","B":"changed","C":"deleted","D":"deleted"}'::jsonb
                       OR (SELECT count(*) FROM demo_warehouse WHERE "ref$" = ANY(p41_refs)) <> 2
                       OR (SELECT count(*) FROM del_probe_audit WHERE event = '_$Data$_.Delete') <> 2 THEN
                        RAISE EXCEPTION 'POST208-41 update run mismatch: statuses=%, audit=%', p41_statuses, (SELECT count(*) FROM del_probe_audit WHERE event = '_$Data$_.Delete');
                    END IF;
                    DELETE FROM demo_warehouse WHERE "ref$" = ANY(p41_refs);
                ELSE
                    IF p41_statuses IS DISTINCT FROM '{"A":"deleted","B":"deleted","C":"deleted","D":"deleted"}'::jsonb
                       OR EXISTS (SELECT FROM demo_warehouse WHERE "ref$" = ANY(p41_refs))
                       OR (SELECT count(*) FROM del_probe_audit WHERE event = '_$Data$_.Delete') <> 4 THEN
                        RAISE EXCEPTION 'POST208-41 control run mismatch: statuses=%', p41_statuses;
                    END IF;
                END IF;
            END LOOP;
            UPDATE a_type_map SET before_delete = orig_wh_bd WHERE type_name = 'demo_warehouse' AND t_typ = 't';
        END;

        -- POST208-42: depth-3 nested pairs (root -> P pairs of Even -> Odd) must scale linearly across
        -- BOTH a_del_nested_<token> AND all depth-scoped a_del_nested_<token>_* staging tables, plus clean rollback.
        DECLARE
            orig_wh_bd text[];
            wh_type_id text := (SELECT id FROM a_type_map WHERE type_name = 'demo_warehouse' AND t_typ = 't');
            p42_saved jsonb;
            p42_refs uuid[];
            p42_n integer;
            p42_i integer;
            root_4 bigint; root_8 bigint; root_16 bigint; root_32 bigint;
            all_4 bigint; all_8 bigint; all_16 bigint; all_32 bigint;
            sc_4 bigint; sc_8 bigint; sc_16 bigint; sc_32 bigint;
            aud_4 bigint; aud_8 bigint; aud_16 bigint; aud_32 bigint;
            st_row record;
        BEGIN
            SELECT before_delete INTO STRICT orig_wh_bd FROM a_type_map WHERE type_name = 'demo_warehouse' AND t_typ = 't';
            UPDATE a_type_map SET before_delete = ARRAY['event_probe_p42'] WHERE type_name = 'demo_warehouse' AND t_typ = 't';
            FOREACH p42_n IN ARRAY ARRAY[9, 17, 33, 65] LOOP
                TRUNCATE del_probe_p42_members;
                FOR p42_i IN 1..p42_n LOOP
                    result := NULL; result.failed := false;
                    CALL a_call_json_save_obj(ctx, result, wh_type_id,
                        jsonb_build_object('-2', 'P42_' || p42_n || '_' || p42_i, '-3', 'P42' || p42_n || 'X' || p42_i, '-9', true), p42_saved);
                    IF result.failed THEN RAISE EXCEPTION 'P42 setup failed: %', result.msg; END IF;
                    INSERT INTO del_probe_p42_members(ref) VALUES ((p42_saved ->> '-1')::uuid);
                END LOOP;
                WITH numbered AS (SELECT ref, row_number() OVER (ORDER BY ref) AS pos FROM del_probe_p42_members)
                UPDATE del_probe_p42_members m SET pos = numbered.pos FROM numbered WHERE numbered.ref = m.ref;
                SELECT array_agg(ref ORDER BY pos) INTO p42_refs FROM del_probe_p42_members;

                TRUNCATE del_probe_audit;
                TRUNCATE del_probe_done_stats;
                UPDATE del_probe_measure_done SET active = true, target_events = p42_n, seen_events = 0;
                result := NULL; result.failed := false;
                CALL a_call_delete_marked_objects(ctx, result, p42_refs, false, out_data);
                SELECT * INTO STRICT st_row FROM del_probe_done_stats;
                IF result.failed OR jsonb_array_length(out_data) <> p42_n
                   OR EXISTS (SELECT FROM jsonb_array_elements(out_data) x WHERE x ->> 'status' <> 'deleted')
                   OR (SELECT count(*) FROM del_probe_audit WHERE event = '_$Data$_.Delete') <> p42_n THEN
                    RAISE EXCEPTION 'POST208-42 batch n=% failed: %', p42_n, out_data;
                END IF;
                IF p42_n = 9 THEN root_4 := st_row.nested_root_total; all_4 := st_row.nested_all_total; sc_4 := st_row.nested_root_scans; aud_4 := st_row.audit_total;
                ELSIF p42_n = 17 THEN root_8 := st_row.nested_root_total; all_8 := st_row.nested_all_total; sc_8 := st_row.nested_root_scans; aud_8 := st_row.audit_total;
                ELSIF p42_n = 33 THEN root_16 := st_row.nested_root_total; all_16 := st_row.nested_all_total; sc_16 := st_row.nested_root_scans; aud_16 := st_row.audit_total;
                ELSE root_32 := st_row.nested_root_total; all_32 := st_row.nested_all_total; sc_32 := st_row.nested_root_scans; aud_32 := st_row.audit_total;
                END IF;
            END LOOP;
            UPDATE del_probe_measure_done SET active = false, target_events = 0, seen_events = 0;
            IF root_4 <= 0 OR all_4 <= 0 OR sc_4 > 2 OR sc_8 <> sc_4 OR sc_16 <> sc_4 OR sc_32 <> sc_4
               OR root_8 > 2 * root_4 OR root_16 > 2 * root_8 OR root_32 > 2 * root_16
               OR all_8 > 2 * all_4 OR all_16 > 2 * all_8 OR all_32 > 2 * all_16
               OR aud_8 > 2 * aud_4 OR aud_16 > 2 * aud_8 OR aud_32 > 2 * aud_16 THEN
                RAISE EXCEPTION 'POST208-42 nested staging did not scale linearly: root(4=% 8=% 16=% 32=%), all(4=% 8=% 16=% 32=%), scans(4=% 8=% 16=% 32=%), audit(4=% 8=% 16=% 32=%)',
                    root_4, root_8, root_16, root_32, all_4, all_8, all_16, all_32, sc_4, sc_8, sc_16, sc_32, aud_4, aud_8, aud_16, aud_32;
            END IF;

            -- Rollback branch: 2 pairs (5 objects); pair 2's Even refuses AFTER Odd succeeds.
            -- Pair 1 + Root succeed (3 deleted), Pair 2 rolls back cleanly (2 remaining -> then Pair 2 Odd deletes on its own turn, Even refused -> 4 deleted, 1 refused).
            TRUNCATE del_probe_p42_members;
            FOR p42_i IN 1..5 LOOP
                result := NULL; result.failed := false;
                CALL a_call_json_save_obj(ctx, result, wh_type_id,
                    jsonb_build_object('-2', 'P42RB_' || p42_i, '-3', 'P42R' || p42_i, '-9', true), p42_saved);
                IF result.failed THEN RAISE EXCEPTION 'P42 rollback setup failed: %', result.msg; END IF;
                INSERT INTO del_probe_p42_members(ref) VALUES ((p42_saved ->> '-1')::uuid);
            END LOOP;
            WITH numbered AS (SELECT ref, row_number() OVER (ORDER BY ref) AS pos FROM del_probe_p42_members)
            UPDATE del_probe_p42_members m SET pos = numbered.pos, refuse_after_odd = (numbered.pos = 4) FROM numbered WHERE numbered.ref = m.ref;
            SELECT array_agg(ref ORDER BY pos) INTO p42_refs FROM del_probe_p42_members;
            TRUNCATE del_probe_audit;
            result := NULL; result.failed := false;
            CALL a_call_delete_marked_objects(ctx, result, p42_refs, false, out_data);
            IF result.failed OR jsonb_array_length(out_data) <> 5
               OR NOT EXISTS (SELECT FROM jsonb_array_elements(out_data) x WHERE x ->> 'ref' = p42_refs[4]::text AND x ->> 'status' = 'refused')
               OR (SELECT count(*) FROM jsonb_array_elements(out_data) x WHERE x ->> 'status' = 'deleted') <> 4
               OR (SELECT count(*) FROM demo_warehouse WHERE "ref$" = ANY(p42_refs)) <> 1
               OR (SELECT count(*) FROM del_probe_audit WHERE event = '_$Data$_.Delete') <> 4 THEN
                RAISE EXCEPTION 'POST208-42 rollback pair mismatch: out=%, audit=%', out_data, (SELECT count(*) FROM del_probe_audit WHERE event = '_$Data$_.Delete');
            END IF;
            DELETE FROM demo_warehouse WHERE "ref$" = ANY(p42_refs);
            UPDATE a_type_map SET before_delete = orig_wh_bd WHERE type_name = 'demo_warehouse' AND t_typ = 't';
        END;

        -- POST208-44: deep nested chains (depth = n for n = 4, 8, 16) must write and drain each nested event
        -- exactly once (n - 1 staging inserts and n - 1 staging deletes, not n*(n-1)/2).
        DECLARE
            orig_wh_bd text[];
            wh_type_id text := (SELECT id FROM a_type_map WHERE type_name = 'demo_warehouse' AND t_typ = 't');
            p44_saved jsonb;
            p44_refs uuid[];
            p44_n integer;
            p44_i integer;
            st_row record;
        BEGIN
            SELECT before_delete INTO STRICT orig_wh_bd FROM a_type_map WHERE type_name = 'demo_warehouse' AND t_typ = 't';
            UPDATE a_type_map SET before_delete = ARRAY['event_probe_p44'] WHERE type_name = 'demo_warehouse' AND t_typ = 't';
            FOREACH p44_n IN ARRAY ARRAY[4, 8, 16] LOOP
                TRUNCATE del_probe_p44_chain;
                FOR p44_i IN 1..p44_n LOOP
                    result := NULL; result.failed := false;
                    CALL a_call_json_save_obj(ctx, result, wh_type_id,
                        jsonb_build_object('-2', 'P44_' || p44_n || '_' || p44_i, '-3', 'P44' || p44_n || 'X' || p44_i, '-9', true), p44_saved);
                    IF result.failed THEN RAISE EXCEPTION 'P44 setup failed: %', result.msg; END IF;
                    INSERT INTO del_probe_p44_chain(ref) VALUES ((p44_saved ->> '-1')::uuid);
                END LOOP;
                WITH numbered AS (SELECT ref, row_number() OVER (ORDER BY ref)::integer AS pos FROM del_probe_p44_chain)
                UPDATE del_probe_p44_chain c SET pos = numbered.pos FROM numbered WHERE numbered.ref = c.ref;
                SELECT array_agg(ref ORDER BY pos) INTO p44_refs FROM del_probe_p44_chain;

                TRUNCATE del_probe_audit;
                TRUNCATE del_probe_done_stats;
                UPDATE del_probe_measure_done SET active = true, target_events = p44_n, seen_events = 0;
                result := NULL; result.failed := false;
                CALL a_call_delete_marked_objects(ctx, result, p44_refs, false, out_data);
                SELECT * INTO STRICT st_row FROM del_probe_done_stats;
                IF result.failed OR jsonb_array_length(out_data) <> p44_n
                   OR EXISTS (SELECT FROM jsonb_array_elements(out_data) x WHERE x ->> 'status' <> 'deleted')
                   OR (SELECT count(*) FROM del_probe_audit WHERE event = '_$Data$_.Delete') <> p44_n
                   OR st_row.nested_inserts <> (p44_n - 1) OR st_row.nested_deletes <> (p44_n - 1)
                   OR st_row.nested_all_total > (p44_n - 1) THEN
                    RAISE EXCEPTION 'POST208-44/48 chain n=% failed: ins=%, del=%, read=%, expected=%, out=%',
                        p44_n, st_row.nested_inserts, st_row.nested_deletes, st_row.nested_all_total, p44_n - 1, out_data;
                END IF;
            END LOOP;
            UPDATE del_probe_measure_done SET active = false, target_events = 0, seen_events = 0;
            UPDATE a_type_map SET before_delete = orig_wh_bd WHERE type_name = 'demo_warehouse' AND t_typ = 't';
        END;

        -- POST208-46: 1 root -> 1 intermediate -> n sibling leaves (n = 4, 8, 16, 32) must transfer
        -- nested events linearly via the indexed nested queue without GUC JSON re-serialization,
        -- and roll back cleanly when a sibling leaf refuses.
        DECLARE
            orig_wh_bd text[];
            wh_type_id text := (SELECT id FROM a_type_map WHERE type_name = 'demo_warehouse' AND t_typ = 't');
            p46_saved jsonb;
            p46_refs uuid[];
            p46_leaves integer;
            p46_total integer;
            p46_i integer;
            st_row record;
        BEGIN
            SELECT before_delete INTO STRICT orig_wh_bd FROM a_type_map WHERE type_name = 'demo_warehouse' AND t_typ = 't';
            UPDATE a_type_map SET before_delete = ARRAY['event_probe_p46'] WHERE type_name = 'demo_warehouse' AND t_typ = 't';
            FOREACH p46_leaves IN ARRAY ARRAY[4, 8, 16, 32] LOOP
                p46_total := p46_leaves + 2;
                TRUNCATE del_probe_p46_group;
                FOR p46_i IN 1..p46_total LOOP
                    result := NULL; result.failed := false;
                    CALL a_call_json_save_obj(ctx, result, wh_type_id,
                        jsonb_build_object('-2', 'P46_' || p46_leaves || '_' || p46_i, '-3', 'P46L' || p46_leaves || 'X' || p46_i, '-9', true), p46_saved);
                    IF result.failed THEN RAISE EXCEPTION 'P46 setup failed: %', result.msg; END IF;
                    INSERT INTO del_probe_p46_group(ref) VALUES ((p46_saved ->> '-1')::uuid);
                END LOOP;
                WITH numbered AS (SELECT ref, row_number() OVER (ORDER BY ref)::integer AS pos FROM del_probe_p46_group)
                UPDATE del_probe_p46_group g SET pos = numbered.pos FROM numbered WHERE numbered.ref = g.ref;
                SELECT array_agg(ref ORDER BY pos) INTO p46_refs FROM del_probe_p46_group;

                TRUNCATE del_probe_audit;
                TRUNCATE del_probe_done_stats;
                UPDATE del_probe_measure_done SET active = true, target_events = p46_total, seen_events = 0;
                result := NULL; result.failed := false;
                CALL a_call_delete_marked_objects(ctx, result, p46_refs, false, out_data);
                SELECT * INTO STRICT st_row FROM del_probe_done_stats;
                IF result.failed OR jsonb_array_length(out_data) <> p46_total
                   OR EXISTS (SELECT FROM jsonb_array_elements(out_data) x WHERE x ->> 'status' <> 'deleted')
                   OR (SELECT count(*) FROM del_probe_audit WHERE event = '_$Data$_.Delete') <> p46_total
                   OR st_row.nested_inserts <> (p46_leaves + 1)
                   OR st_row.nested_deletes <> (p46_leaves + 1)
                   OR st_row.nested_all_total > (3 * p46_leaves + 2)
                   OR st_row.nested_root_scans > 2 THEN
                    RAISE EXCEPTION 'POST208-46 leaves=% failed: ins=%, del=%, read=%, scans=%, out=%',
                        p46_leaves, st_row.nested_inserts, st_row.nested_deletes, st_row.nested_all_total, st_row.nested_root_scans, out_data;
                END IF;
            END LOOP;

            -- Refusal rollback branch: leaf #4 refuses after earlier leaves succeeded; the entire group must stay intact with 0 Delete events.
            UPDATE del_probe_measure_done SET active = false, target_events = 0, seen_events = 0;
            TRUNCATE del_probe_p46_group;
            FOR p46_i IN 1..6 LOOP
                result := NULL; result.failed := false;
                CALL a_call_json_save_obj(ctx, result, wh_type_id,
                    jsonb_build_object('-2', 'P46RB_' || p46_i, '-3', 'P46R' || p46_i, '-9', true), p46_saved);
                IF result.failed THEN RAISE EXCEPTION 'P46 rollback setup failed: %', result.msg; END IF;
                INSERT INTO del_probe_p46_group(ref) VALUES ((p46_saved ->> '-1')::uuid);
            END LOOP;
            WITH numbered AS (SELECT ref, row_number() OVER (ORDER BY ref)::integer AS pos FROM del_probe_p46_group)
            UPDATE del_probe_p46_group g SET pos = numbered.pos, refuse = (numbered.pos = 5) FROM numbered WHERE numbered.ref = g.ref;
            SELECT array_agg(ref ORDER BY pos) INTO p46_refs FROM del_probe_p46_group;

            TRUNCATE del_probe_audit;
            result := NULL; result.failed := false;
            CALL a_call_delete_marked_objects(ctx, result, p46_refs, false, out_data);
            IF result.failed OR jsonb_array_length(out_data) <> 6
               OR NOT EXISTS (SELECT FROM jsonb_array_elements(out_data) x WHERE x ->> 'ref' = p46_refs[1]::text AND x ->> 'status' = 'refused')
               OR NOT EXISTS (SELECT FROM jsonb_array_elements(out_data) x WHERE x ->> 'ref' = p46_refs[2]::text AND x ->> 'status' = 'refused')
               OR NOT EXISTS (SELECT FROM jsonb_array_elements(out_data) x WHERE x ->> 'ref' = p46_refs[5]::text AND x ->> 'status' = 'refused')
               OR (SELECT count(*) FROM jsonb_array_elements(out_data) x WHERE x ->> 'status' = 'deleted') <> 3
               OR (SELECT count(*) FROM demo_warehouse WHERE "ref$" = ANY(p46_refs)) <> 3
               OR (SELECT count(*) FROM del_probe_audit WHERE event = '_$Data$_.Delete') <> 3 THEN
                RAISE EXCEPTION 'POST208-46 rollback mismatch: out=%, rem=%, audit=%',
                    out_data, (SELECT count(*) FROM demo_warehouse WHERE "ref$" = ANY(p46_refs)),
                    (SELECT count(*) FROM del_probe_audit WHERE event = '_$Data$_.Delete');
            END IF;
            DELETE FROM demo_warehouse WHERE "ref$" = ANY(p46_refs);
            UPDATE a_type_map SET before_delete = orig_wh_bd WHERE type_name = 'demo_warehouse' AND t_typ = 't';
        END;
    END;
END;
$administration$;
ROLLBACK;
