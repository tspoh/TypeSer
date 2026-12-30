-- Run against a locally published Warehouse demo. The fixture and all its data roll back.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL search_path = demo_typeser, pg_temp;
SET LOCAL client_min_messages = warning;
SET LOCAL plpgsql.check_asserts = on;
SET LOCAL typeser.environment = 'dev';

CREATE TEMP TABLE swp_event(stage text, ref uuid, operation text, version bigint, params jsonb, loaded boolean) ON COMMIT DROP;
-- psql receives T2L01 notices directly. Java normally persists them on a separate connection.
CREATE TEMP TABLE swp_audit(event text, object_ref uuid) ON COMMIT DROP;
ALTER FUNCTION a_event_log_emit(a_ctx,text,uuid,text,text,smallint,text) RENAME TO swp_emit_notice;
CREATE FUNCTION a_event_log_emit(in_ctx a_ctx, in_event text, in_object uuid DEFAULT NULL, in_comment text DEFAULT '',
    in_presentation text DEFAULT '', in_level smallint DEFAULT 3, in_presentation_before text DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql AS $$
BEGIN
    INSERT INTO swp_audit VALUES (in_event,in_object);
    RETURN swp_emit_notice(in_ctx,in_event,in_object,in_comment,in_presentation,in_level,in_presentation_before);
END $$;
UPDATE a_type_map SET before_write = ARRAY['event_swp_before'], on_write = ARRAY['event_swp_after'],
    before_delete = ARRAY['event_swp_before_delete'], on_delete = ARRAY['event_swp_after_delete']
    WHERE type_name IN ('demo_warehouse', 'demo_sku', 'demo_purchase_receipt', 'demo_sku_property', 'demo_feature_ticket', 'demo_attachment');

CREATE OR REPLACE FUNCTION a_before_write_trigger_dispatch(in_trigger_name text, in_ctx a_ctx, in_result a_result, in_write_ctx a_before_write_ctx,
    INOUT in_object_row anyelement, OUT result a_result, OUT write_state jsonb, OUT document_mode text, OUT sets a_document_set[],
    OUT clear_blobs integer[])
RETURNS record LANGUAGE plpgsql AS $$
DECLARE w demo_warehouse; removed boolean; original jsonb:=to_jsonb(in_object_row); nested demo_attachment;
BEGIN
    IF in_trigger_name='event_swp_later' THEN
        ASSERT cardinality(in_write_ctx.clear_blobs)=1 AND (original->>'file$')::int=3;
        ASSERT in_write_ctx.is_last;
        CALL a_clear_blob(in_write_ctx,'file$');
        result:=in_result; write_state:=in_write_ctx.write_state; clear_blobs:=in_write_ctx.clear_blobs;
        document_mode:=in_write_ctx.document_mode; sets:=in_write_ctx.sets;
        RETURN;
    END IF;
    ASSERT in_trigger_name = 'event_swp_before';
    ASSERT in_write_ctx.clear_blobs IS NULL;
    ASSERT in_write_ctx.write_state = '{}'::jsonb;
    ASSERT NOT (to_jsonb(in_write_ctx) ? 'old_data_rel');
    ASSERT NOT EXISTS (SELECT FROM pg_class WHERE relnamespace=pg_my_temp_schema() AND relname LIKE 'a_write_old_%');
    ASSERT NOT (to_jsonb(in_write_ctx) ? 'candidate_data_rel');
    ASSERT NOT EXISTS (SELECT FROM pg_class WHERE relnamespace=pg_my_temp_schema()
        AND (relname LIKE 'a_write_data_%' OR relname='a_write_slots'));
    ASSERT (SELECT typrelid FROM pg_type WHERE oid=pg_typeof(in_object_row))=(SELECT class_oid FROM a_type_map WHERE id=in_write_ctx.type_id);
    ASSERT (original->>'ref$')::uuid=in_write_ctx.ref;
    in_write_ctx.write_state := jsonb_build_object('ref',in_write_ctx.ref,'source',in_write_ctx.params);
    INSERT INTO swp_event VALUES ('before', in_write_ctx.ref, in_write_ctx.operation, in_write_ctx.expected_version, in_write_ctx.params, in_write_ctx.load_mode);
    IF in_write_ctx.params = '"refuse before"'::jsonb THEN
        CALL a_log_error(in_result.msg, in_result.failed, 'SWP BeforeWrite refusal');
    ELSIF in_write_ctx.params = '"nested"'::jsonb THEN
        SELECT * INTO STRICT w FROM demo_warehouse WHERE "predefined_name$"='north$';
        w.ref$ := NULL; w.version$ := 0; w.description$ := 'SWP nested write';
        CALL a_call_save_obj(in_ctx, in_result, w);
        IF NOT in_result.failed THEN CALL a_call_delete_obj(in_ctx, in_result, w, removed); END IF;
    END IF;
    ASSERT to_jsonb(in_object_row)=original;
    IF in_write_ctx.params = '"wrong version"'::jsonb THEN
        in_object_row:=jsonb_populate_record(in_object_row,jsonb_build_object('version$',in_write_ctx.expected_version+1));
    ELSIF in_write_ctx.params = '"wrong ref"'::jsonb THEN
        in_object_row:=jsonb_populate_record(in_object_row,jsonb_build_object('ref$',a_uuid_v7(right(in_write_ctx.type_id,4)::a_table_id_domain)));
    ELSIF in_write_ctx.params = '"null candidate"'::jsonb THEN
        in_object_row:=NULL;
    ELSIF in_write_ctx.params ? 'clear' THEN
        CALL a_clear_blob(in_write_ctx,'file$');
        CALL a_clear_blob(in_write_ctx,'file$');
        ASSERT cardinality(in_write_ctx.clear_blobs)=1;
        IF in_write_ctx.params ? 'other' THEN
            SELECT * INTO STRICT nested FROM demo_attachment WHERE ref$=(in_write_ctx.params->>'other')::uuid;
            CALL a_call_save_obj(in_ctx,in_result,nested);
        END IF;
        IF in_write_ctx.params ? 'forge' THEN
            in_object_row:=jsonb_populate_record(in_object_row,'{"file$":173}');
        END IF;
    ELSIF in_write_ctx.params = '"bad attribute"'::jsonb THEN
        CALL a_clear_blob(in_write_ctx,'description$');
    END IF;
    result:=in_result;
    write_state:=in_write_ctx.write_state;
    document_mode:=in_write_ctx.document_mode;
    sets:=in_write_ctx.sets;
    clear_blobs:=in_write_ctx.clear_blobs;
END $$;
CREATE OR REPLACE FUNCTION a_on_write_trigger_dispatch(in_trigger_name text, in_ctx a_ctx, in_result a_result, in_write_ctx a_on_write_ctx, in_object_row anyelement)
RETURNS a_write_outcome LANGUAGE plpgsql AS $$
BEGIN
    ASSERT in_trigger_name = 'event_swp_after';
    ASSERT NOT (to_jsonb(in_write_ctx) ? 'stored_data_rel');
    ASSERT (to_jsonb(in_object_row)->>'ref$')::uuid=in_write_ctx.ref;
    ASSERT (SELECT typrelid FROM pg_type WHERE oid=pg_typeof(in_object_row))=(SELECT class_oid FROM a_type_map WHERE id=in_write_ctx.type_id);
    -- Assigning an IN argument must not alter the actual stored object.
    in_object_row:=NULL;
    ASSERT NOT (to_jsonb(in_write_ctx) ? 'old_data_rel');
    ASSERT in_write_ctx.write_state = jsonb_build_object('ref',in_write_ctx.ref,'source',in_write_ctx.params);
    INSERT INTO swp_event VALUES ('after', in_write_ctx.ref, in_write_ctx.operation, in_write_ctx.expected_version, in_write_ctx.params, in_write_ctx.load_mode);
    IF in_write_ctx.params = '"refuse after"'::jsonb OR in_write_ctx.params ? 'refuse_clear' THEN
        CALL a_log_error(in_result.msg, in_result.failed, 'SWP OnWrite refusal');
    END IF;
    RETURN ROW(in_result,in_write_ctx.write_state,in_write_ctx.sets)::a_write_outcome;
END $$;
CREATE OR REPLACE FUNCTION a_before_delete_trigger_dispatch(in_trigger_name text, in_ctx a_ctx, in_result a_result, in_write_ctx a_delete_ctx)
RETURNS a_result LANGUAGE plpgsql AS $$
DECLARE old_desc text;
BEGIN
    ASSERT in_trigger_name = 'event_swp_before_delete';
    INSERT INTO swp_event VALUES ('before delete', in_write_ctx.ref, 'delete', in_write_ctx.expected_version, NULL, in_write_ctx.load_mode);
    EXECUTE format('SELECT to_jsonb(r)->>''description$'' FROM %s r', in_write_ctx.old_data_rel) INTO old_desc;
    IF old_desc = 'SWP refuse delete' THEN
        CALL a_log_error(in_result.msg, in_result.failed, 'SWP BeforeDelete refusal');
    END IF;
    RETURN in_result;
END $$;
CREATE OR REPLACE FUNCTION a_on_delete_trigger_dispatch(in_trigger_name text, in_ctx a_ctx, in_result a_result, in_write_ctx a_delete_ctx)
RETURNS a_result LANGUAGE plpgsql AS $$
BEGIN
    ASSERT in_trigger_name = 'event_swp_after_delete';
    INSERT INTO swp_event VALUES ('after delete', in_write_ctx.ref, 'delete', in_write_ctx.expected_version, NULL, in_write_ctx.load_mode);
    RETURN in_result;
END $$;

CREATE FUNCTION pg_temp.swp_actor() RETURNS a_ctx LANGUAGE plpgsql AS $$
DECLARE actor a_ctx;
BEGIN
    SELECT id INTO STRICT actor.current_user_ref FROM a_auth_user WHERE email='1@localhost' AND dba;
    actor.real_user_ref := actor.current_user_ref;
    actor.is_debug := true;
    actor.site := a_runtime_site_ref(2::smallint);
    CALL a_set_user_context(actor);
    RETURN actor;
END $$;

CREATE FUNCTION pg_temp.swp_positional(w demo_warehouse, token text, version integer) RETURNS jsonb LANGUAGE sql AS $$
    SELECT jsonb_build_array(token) || jsonb_agg(CASE WHEN field_name='version$' THEN to_jsonb(version)
        ELSE to_jsonb(w)->field_name END ORDER BY field_id DESC)
    FROM a_type_field_map WHERE owner_name='demo_warehouse' AND field_name NOT IN ('ref$','predefined_name$');
$$;

DO $wire$
DECLARE
    actor a_ctx := pg_temp.swp_actor(); r a_result; w demo_warehouse; seed demo_warehouse;
    test_params jsonb; api text; request jsonb; response jsonb; positional jsonb;
    tid text := (SELECT id FROM a_type_map WHERE type_name='demo_warehouse');
    type_ref uuid := ('00000000-0000-0000-0000-00000000' || right(tid,4))::uuid;
BEGIN
    ASSERT NOT EXISTS (SELECT FROM pg_proc p WHERE p.pronamespace=current_schema()::regnamespace
        AND p.proname IN ('a_save_object_row','a_call_save_obj','a_call_json_save_obj','a_call_conf_save_obj','a_call_delete_obj')
        AND has_function_privilege('r1_runtime',p.oid,'EXECUTE')), 'Load procedures are reserved for trusted callers';
    r.failed := false;
    SELECT * INTO STRICT seed FROM demo_warehouse WHERE predefined_name$='north$';
    positional := pg_temp.swp_positional(seed,right(tid,4),0);
    FOREACH api IN ARRAY ARRAY['typed','json','positional','www'] LOOP
        FOREACH test_params IN ARRAY ARRAY[NULL::jsonb,'null','{}','{"action":["review",0]}','[1,false]','"text"','-1.5','false','true'] LOOP
            TRUNCATE swp_event;
            r := NULL; r.failed := false;
            CASE api
            WHEN 'typed' THEN
                w := seed; w.ref$ := NULL; w.version$ := 0;
                CALL a_call_save_obj(actor,r,w,test_params);
            WHEN 'json' THEN CALL a_call_json_save_obj(actor,r,tid,'{"-2":"SWP JSON"}',response,in_params => test_params);
            WHEN 'positional' THEN CALL a_call_conf_save_obj(actor,r,positional,response,test_params);
            WHEN 'www' THEN
                request := jsonb_build_object('1',type_ref,'2','{"-2":"SWP web"}'::jsonb,'3','[]'::jsonb,'4',gen_random_uuid());
                IF test_params IS NOT NULL THEN request := request || jsonb_build_object('6',test_params); END IF;
                CALL a_call_www_save_obj(actor,r,request,response);
            END CASE;
            ASSERT NOT r.failed, format('%s %s: %s',api,test_params,r.msg);
            ASSERT (SELECT array_agg(stage ORDER BY stage)=ARRAY['after','before'] AND
                bool_and(test_params IS NOT DISTINCT FROM swp_event.params AND loaded IS FALSE AND operation='insert' AND version=0)
                FROM swp_event), format('%s lost %s',api,test_params);
        END LOOP;
    END LOOP;
    -- Each invalid return must abort before the next handler and roll back its side effects.
    TRUNCATE swp_event;
    FOREACH api IN ARRAY ARRAY['wrong version','wrong ref','null candidate'] LOOP
        w := seed;
        CALL a_call_save_obj(actor,r,w,to_jsonb(api));
        ASSERT r.failed AND r.msg::text LIKE CASE api
            WHEN 'wrong version' THEN '%BeforeWrite changed the candidate object version%'
            WHEN 'wrong ref' THEN '%BeforeWrite cannot change an existing object ref%'
            ELSE '%BeforeWrite must return one candidate%' END, r.msg::text;
        ASSERT NOT EXISTS (SELECT FROM swp_event) AND (SELECT version$=seed.version$ FROM demo_warehouse WHERE ref$=seed.ref$);
        r:=NULL; r.failed:=false;
    END LOOP;
    CALL a_call_www_save_obj(actor,r,request || '{"7":true}',response);
    ASSERT r.failed AND r.msg::text LIKE '%Save object request%',r.msg::text;
    TRUNCATE swp_event;
    r := NULL; r.failed := false;
    request := jsonb_set(request,'{4}',to_jsonb(gen_random_uuid())) || '{"6":{"load_mode":true}}';
    CALL a_call_www_save_obj(actor,r,request,response);
    ASSERT NOT r.failed AND (SELECT count(*)=2 AND bool_and(loaded IS FALSE AND swp_event.params='{"load_mode":true}') FROM swp_event),r.msg::text;
    request := jsonb_set(request,'{4}',to_jsonb(gen_random_uuid()));
    request := jsonb_set(request,'{2,-6}',to_jsonb(a_uuid_v7(right(tid,4)::a_table_id_domain)));
    CALL a_call_www_save_obj(actor,r,request,response);
    ASSERT r.failed AND r.msg::text LIKE '%existing folder%',r.msg::text;
    -- None of the four entry points allocated a candidate slot for its subscribers.
    ASSERT to_regclass('pg_temp.a_write_slots') IS NULL;
END $wire$;

-- Exercise the optional per-object number registry on both pre-NUM and NUM publications.
CREATE TABLE IF NOT EXISTS a_object_number (
    object_ref uuid PRIMARY KEY, type_id text NOT NULL, series_id text NOT NULL, scope_key text NOT NULL,
    code_num numeric(15,0), code_text text COLLATE "C", CHECK ((code_num IS NULL) <> (code_text IS NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS a_object_number_num_idx ON a_object_number(series_id,scope_key,code_num,object_ref)
    WHERE code_num IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS a_object_number_text_idx ON a_object_number(series_id,scope_key,code_text COLLATE "C",object_ref)
    WHERE code_text IS NOT NULL;
DO $load$
DECLARE
    actor a_ctx := pg_temp.swp_actor(); r a_result; w demo_warehouse; d demo_purchase_receipt;
    property demo_sku_property;
    tid text := (SELECT id FROM a_type_map WHERE type_name='demo_warehouse');
    sku_id text := (SELECT id FROM a_type_map WHERE type_name='demo_sku');
    ticket_id text := (SELECT id FROM a_type_map WHERE type_name='demo_feature_ticket');
    attachment_id text := (SELECT id FROM a_type_map WHERE type_name='demo_attachment');
    parent uuid := a_uuid_v7(right(tid,4)::a_table_id_domain); child uuid := a_uuid_v7(right(tid,4)::a_table_id_domain);
    other uuid := a_uuid_v7(right(tid,4)::a_table_id_domain); folder_sku uuid := a_uuid_v7(right(sku_id,4)::a_table_id_domain);
    refusal text; removed boolean;
    data jsonb; saved jsonb; positional jsonb; sku_ref jsonb; kind_ref text; n integer;
BEGIN
    TRUNCATE swp_event;
    r.failed := false;
    data := jsonb_build_object('-1',child,'-6',parent,'-2','SWP arrives first');
    CALL a_call_json_save_obj(actor,r,tid,data,saved,in_params => '"nested"',in_load_mode => true);
    ASSERT NOT r.failed AND (saved->>'-1')::uuid=child AND (saved->>'-16')::int=0,r.msg::text;
    ASSERT (SELECT count(*)=2 AND bool_and(loaded IS TRUE AND params='"nested"') FROM swp_event WHERE ref=child);
    ASSERT (SELECT count(*)=4 AND bool_and(loaded IS FALSE AND params IS NULL) FROM swp_event WHERE ref<>child);
    SELECT * INTO STRICT w FROM demo_warehouse WHERE ref$=child;
    w.ref$ := parent; w.parent$ := ('00000000-0000-0000-0000-00000000' || right(tid,4))::uuid; w.is_group$ := true; w.version$ := NULL;
    CALL a_call_save_obj(actor,r,w,in_load_mode => true);
    ASSERT NOT r.failed AND w.ref$=parent AND w.version$=0,r.msg::text;
    w.version$ := NULL; w.description$ := 'SWP repeated';
    CALL a_call_save_obj(actor,r,w,in_load_mode => true);
    ASSERT NOT r.failed AND w.ref$=parent AND w.version$=1,r.msg::text;
    CALL a_call_json_save_obj(actor,r,tid,data || '{"-16":null}',saved,in_load_mode => true);
    CALL a_call_json_save_obj(actor,r,tid,data,saved,in_load_mode => true);
    ASSERT NOT r.failed AND (saved->>'-16')::int=2,r.msg::text;
    CALL a_call_json_save_obj(actor,r,tid,data || '{"-16":0}',saved,in_load_mode => true);
    ASSERT r.failed AND r.msg::text LIKE '%changed by another session%',r.msg::text;
    r := NULL; r.failed := false;
    SELECT pg_temp.swp_positional(s,child::text,NULL) INTO STRICT positional FROM demo_warehouse s WHERE ref$=child;
    CALL a_call_conf_save_obj(actor,r,positional,saved,in_load_mode => true);
    ASSERT NOT r.failed AND (SELECT version$=3 FROM demo_warehouse WHERE ref$=child),r.msg::text;
    FOREACH refusal IN ARRAY ARRAY['refuse before','refuse after'] LOOP
        CALL a_call_json_save_obj(actor,r,tid,jsonb_build_object('-1',other),saved,in_params => to_jsonb(refusal),in_load_mode => true);
        ASSERT r.failed AND r.msg::text LIKE '%refusal%' AND NOT EXISTS (SELECT FROM demo_warehouse WHERE ref$=other),r.msg::text;
        ASSERT NOT EXISTS (SELECT FROM swp_event WHERE ref=other) AND NOT EXISTS (SELECT FROM swp_audit WHERE object_ref=other);
        r := NULL; r.failed := false;
    END LOOP;
    -- Load-mode delete removes only the target object without cascading to children.
    CALL a_call_delete_obj(actor,r,w,removed,in_load_mode => true);
    ASSERT NOT r.failed AND removed AND EXISTS (SELECT FROM demo_warehouse WHERE ref$=child AND parent$=parent),r.msg::text;
    ASSERT (SELECT count(*)=2 AND bool_and(loaded IS TRUE) FROM swp_event WHERE ref=parent AND operation='delete');
    ASSERT (SELECT array_agg(event ORDER BY event)=ARRAY['_$Data$_.Delete','_$Data$_.New','_$Data$_.Update'] FROM swp_audit WHERE object_ref=parent);
    -- Ordinary delete cascades to children and rolls back atomically if any child refuses in BeforeDelete.
    CALL a_call_json_save_obj(actor,r,tid,'{"-2":"SWP cascade folder","-7":true}',saved);
    ASSERT NOT r.failed,r.msg::text;
    CALL a_call_json_save_obj(actor,r,tid,jsonb_build_object('-2','SWP refuse delete','-6',saved->'-1'),data);
    ASSERT NOT r.failed,r.msg::text;
    SELECT * INTO STRICT w FROM demo_warehouse WHERE ref$=(saved->>'-1')::uuid;
    CALL a_call_delete_obj(actor,r,w,removed);
    ASSERT r.failed AND NOT removed AND r.msg::text LIKE '%SWP BeforeDelete refusal%'
       AND EXISTS (SELECT FROM demo_warehouse WHERE ref$=w.ref$)
       AND EXISTS (SELECT FROM demo_warehouse WHERE ref$=(data->>'-1')::uuid)
       AND NOT EXISTS (SELECT FROM swp_audit WHERE object_ref IN (w.ref$,(data->>'-1')::uuid) AND event='_$Data$_.Delete'),r.msg::text;
    r := NULL; r.failed := false;
    CALL a_call_json_save_obj(actor,r,tid,jsonb_build_object('-1',data->'-1','-2','SWP cascade child','-6',saved->'-1','-16',0),data);
    ASSERT NOT r.failed,r.msg::text;
    CALL a_call_delete_obj(actor,r,w,removed);
    ASSERT NOT r.failed AND removed
       AND NOT EXISTS (SELECT FROM demo_warehouse WHERE ref$ IN (w.ref$,(data->>'-1')::uuid))
       AND EXISTS (SELECT FROM swp_audit WHERE object_ref=w.ref$ AND event='_$Data$_.Delete')
       AND EXISTS (SELECT FROM swp_audit WHERE object_ref=(data->>'-1')::uuid AND event='_$Data$_.Delete'),r.msg::text;
    CALL a_call_json_save_obj(actor,r,tid,jsonb_build_object('-1',a_uuid_v7(right(sku_id,4)::a_table_id_domain)),saved,in_load_mode => true);
    ASSERT r.failed AND r.msg::text LIKE '%type does not match%',r.msg::text;
    r := NULL; r.failed := false;
    SELECT max(code$)+10 INTO n FROM demo_sku;
    FOR i IN 1..2 LOOP
        CALL a_call_json_save_obj(actor,r,sku_id,jsonb_build_object('-3',n),saved,in_load_mode => true);
        ASSERT NOT r.failed AND (saved->>'-3')::int=n,r.msg::text;
    END LOOP;
    ASSERT (SELECT count(*)=2 AND count(DISTINCT object_ref)=2 FROM a_object_number
        WHERE type_id=sku_id AND series_id=sku_id AND scope_key='' AND code_num=n);
    CALL a_call_json_save_obj(actor,r,sku_id,jsonb_build_object('-1',saved->'-1','-3',n+10),data,
        in_params => '"refuse after"',in_load_mode => true);
    ASSERT r.failed AND (SELECT code_num=n FROM a_object_number WHERE object_ref=(saved->>'-1')::uuid);
    r := NULL; r.failed := false;
    CALL a_call_json_save_obj(actor,r,sku_id,'{"-3":0}',saved,in_load_mode => true);
    ASSERT NOT r.failed AND (saved->>'-3')::int=0,r.msg::text;
    sku_ref := saved->'-1';
    ASSERT NOT EXISTS (SELECT FROM a_object_number WHERE object_ref=(sku_ref#>>'{}')::uuid);
    CALL a_call_json_save_obj(actor,r,sku_id,jsonb_build_object('-3',n),saved);
    ASSERT r.failed AND r.msg::text LIKE '%already in use%',r.msg::text;
    r := NULL; r.failed := false;
    CALL a_call_json_save_obj(actor,r,sku_id,'{}',saved);
    ASSERT NOT r.failed AND (saved->>'-3')::int=n+1,r.msg::text;
    -- An existing item cannot change between item and folder even in load mode.
    SELECT min(ref$::text) INTO kind_ref FROM demo_sku_kind;
    CALL a_call_json_save_obj(actor,r,sku_id,jsonb_build_object('-1',sku_ref,'-7',true,'1',kind_ref),saved,in_load_mode => true);
    ASSERT r.failed AND r.msg::text LIKE '%existing item%',r.msg::text;
    r := NULL; r.failed := false;
    -- A folder cannot receive an item-only field, including during a load.
    CALL a_call_json_save_obj(actor,r,sku_id,jsonb_build_object('-1',folder_sku,'-7',true,'1',kind_ref),saved,in_load_mode => true);
    ASSERT r.failed AND r.msg::text LIKE '%kind$ is unavailable%',r.msg::text;
    ASSERT NOT EXISTS (SELECT FROM demo_sku WHERE ref$=folder_sku);
    r := NULL; r.failed := false;
    CALL a_call_json_save_obj(actor,r,sku_id,jsonb_build_object('-1',folder_sku,'-7',true),saved,in_load_mode => true);
    ASSERT NOT r.failed AND saved->>'1' IS NULL,r.msg::text;
    CALL a_call_json_save_obj(actor,r,sku_id,jsonb_build_object('-1',folder_sku,'-7',false),saved,in_load_mode => true);
    ASSERT r.failed AND r.msg::text LIKE '%existing item%',r.msg::text;
    r := NULL; r.failed := false;
    -- Only an ordinary save requires a non-empty owner (single-ref and union).
    CALL a_call_json_save_obj(actor,r,ticket_id,'{"-2":"Missing owner"}',saved);
    ASSERT r.failed AND r.msg::text LIKE '%Owner must be filled%',r.msg::text;
    r := NULL; r.failed := false;
    CALL a_call_json_save_obj(actor,r,ticket_id,'{"-2":"Missing owner load"}',saved,in_load_mode => true);
    ASSERT NOT r.failed,r.msg::text;
    ASSERT EXISTS (SELECT FROM demo_feature_ticket WHERE ref$=(saved->>'-1')::uuid AND
        owner$=('00000000-0000-0000-0000-00000000'||right(tid,4))::uuid);
    r := NULL; r.failed := false;
    CALL a_call_json_save_obj(actor,r,ticket_id,jsonb_build_object('-2','Forward owner load','-8',a_uuid_v7(right(tid,4)::a_table_id_domain)),saved,in_load_mode => true);
    ASSERT NOT r.failed,r.msg::text;
    -- POST208-09: ordinary save rejects nonexistent owner for both single-ref and union owner$.
    CALL a_call_json_save_obj(actor,r,ticket_id,jsonb_build_object('-2','Missing target owner','-8',a_uuid_v7(right(tid,4)::a_table_id_domain)),saved);
    ASSERT r.failed AND r.msg::text LIKE '%Owner object does not exist%',r.msg::text;
    r := NULL; r.failed := false;
    CALL a_call_json_save_obj(actor,r,attachment_id,'{"-2":"Missing union owner"}',saved);
    ASSERT r.failed AND r.msg::text LIKE '%Owner must be filled%',r.msg::text;
    r := NULL; r.failed := false;
    CALL a_call_json_save_obj(actor,r,attachment_id,'{"-2":"Missing union owner load"}',saved,in_load_mode => true);
    ASSERT NOT r.failed,r.msg::text;
    ASSERT EXISTS (SELECT FROM demo_attachment WHERE ref$=(saved->>'-1')::uuid AND
        owner$ IS NULL);
    -- Updating an attachment without bytes preserves its generation. Uploads
    -- increment the actual previous value on the next replacement.
    CREATE TEMP TABLE a_blob_upload(field_id integer PRIMARY KEY, mime uuid, clear boolean NOT NULL, data bytea, candidate_rel regclass) ON COMMIT DROP;
    INSERT INTO pg_temp.a_blob_upload(field_id,clear,data)
        SELECT field_id::integer,false,'one'::bytea FROM a_type_field_map WHERE owner_id=attachment_id AND field_name='file$';
    CALL a_call_json_save_obj(actor,r,attachment_id,saved-'-15',data,in_load_mode => true);
    ASSERT NOT r.failed,r.msg::text;
    ASSERT EXISTS (SELECT FROM demo_attachment WHERE ref$=(data->>'-1')::uuid AND file$=1);
    CALL a_call_json_save_obj(actor,r,attachment_id,data-'-15',saved,in_load_mode => true);
    ASSERT NOT r.failed,r.msg::text;
    ASSERT EXISTS (SELECT FROM demo_attachment WHERE ref$=(saved->>'-1')::uuid AND file$=1);
    INSERT INTO pg_temp.a_blob_upload(field_id,clear,data)
        SELECT field_id::integer,false,'two'::bytea FROM a_type_field_map WHERE owner_id=attachment_id AND field_name='file$';
    CALL a_call_json_save_obj(actor,r,attachment_id,saved-'-15',data,in_load_mode => true);
    ASSERT NOT r.failed,r.msg::text;
    ASSERT EXISTS (SELECT FROM demo_attachment WHERE ref$=(data->>'-1')::uuid AND file$=2);
    ASSERT data->>'-1'=saved->>'-1';
    ASSERT EXISTS (SELECT FROM a_blob b WHERE b.owner=(saved->>'-1')::uuid AND b.version=2 AND b.data='two'::bytea);
    r := NULL; r.failed := false;
    CALL a_call_json_save_obj(actor,r,attachment_id,jsonb_build_object('-2','Missing union target owner','-8',a_uuid_v7(right(sku_id,4)::a_table_id_domain)),saved);
    ASSERT r.failed AND r.msg::text LIKE '%Owner object does not exist%',r.msg::text;
    r := NULL; r.failed := false;
    CALL a_call_json_save_obj(actor,r,attachment_id,jsonb_build_object('-2','Forward union owner','-8',a_uuid_v7(right(sku_id,4)::a_table_id_domain)),saved,in_load_mode => true);
    ASSERT NOT r.failed,r.msg::text;
    SELECT * INTO STRICT d FROM demo_purchase_receipt LIMIT 1;
    d.ref$ := NULL; d.version$ := 0; d.is_deleted$ := true; d.posted$ := true; d.code$ := '';
    CALL a_call_save_obj(actor,r,d);
    ASSERT r.failed AND r.msg::text LIKE '%marked for deletion%',r.msg::text;
    r := NULL; r.failed := false;
    CALL a_call_save_obj(actor,r,d,in_load_mode => true);
    ASSERT r.failed AND r.msg::text LIKE '%marked for deletion%',r.msg::text;
    r := NULL; r.failed := false;
    d.posted$ := false;
    CALL a_call_save_obj(actor,r,d,in_load_mode => true);
    ASSERT NOT r.failed AND d.is_deleted$ AND NOT d.posted$ AND d.code$='',r.msg::text;
    d.code$ := 'SWP-17';
    CALL a_call_save_obj(actor,r,d,in_load_mode => true);
    ASSERT NOT r.failed AND (SELECT code_text='SWP-17' AND code_num IS NULL FROM a_object_number WHERE object_ref=d.ref$),r.msg::text;
    CALL a_call_delete_obj(actor,r,d,removed,in_load_mode => true);
    ASSERT NOT r.failed AND removed AND NOT EXISTS (SELECT FROM a_object_number WHERE object_ref=d.ref$),r.msg::text;
    SELECT * INTO STRICT property FROM demo_sku_property WHERE type$ IS NOT NULL LIMIT 1;
    property.ref$ := NULL; property.version$ := 0;
    SELECT id INTO STRICT property.type$ FROM a_type_map WHERE type_name='demo_purchase_receipt';
    CALL a_call_save_obj(actor,r,property);
    ASSERT r.failed AND r.msg::text LIKE '%not a member of the plan%',r.msg::text;
    r := NULL; r.failed := false;
    CALL a_call_save_obj(actor,r,property,in_load_mode => true);
    ASSERT r.failed AND r.msg::text LIKE '%not a member of the plan%',r.msg::text;
    r := NULL; r.failed := false;
    SELECT type$ INTO STRICT property.type$ FROM demo_sku_property WHERE type$ IS NOT NULL LIMIT 1;
    CALL a_call_save_obj(actor,r,property,in_load_mode => true);
    ASSERT NOT r.failed AND property.version$=0,r.msg::text;

    -- Historical cycles and item-as-parent survive a load (preserving existing item/folder kind).
    -- Ordinary writes still validate the complete parent path.
    CALL a_call_json_save_obj(actor,r,tid,jsonb_build_object('-1',parent,'-6',child,'-7',true),saved,in_load_mode => true);
    ASSERT NOT r.failed,r.msg::text;
    CALL a_call_json_save_obj(actor,r,tid,jsonb_build_object('-1',child,'-6',parent,'-7',false),saved,in_load_mode => true);
    ASSERT NOT r.failed,r.msg::text;
    CALL a_call_json_save_obj(actor,r,tid,saved - '-15',data);
    ASSERT r.failed AND r.msg::text LIKE '%cycle%',r.msg::text;
    ASSERT to_regclass('pg_temp.a_write_slots') IS NULL;
END $load$;

DO $clear$
DECLARE
    actor a_ctx:=pg_temp.swp_actor(); r a_result:=(false,'{}',false);
    tid text:=(SELECT id FROM a_type_map WHERE type_name='demo_attachment');
    file_id integer:=(SELECT field_id::int FROM a_type_field_map WHERE owner_id=tid AND field_name='file$');
    parent uuid:=(SELECT ref$ FROM demo_sku WHERE NOT is_group$ LIMIT 1);
    original jsonb; reply jsonb; other jsonb; ident uuid; mode jsonb; trapped boolean;
BEGIN
    INSERT INTO pg_temp.a_blob_upload(field_id,clear,data) VALUES(file_id,false,'nested');
    CALL a_call_json_save_obj(actor,r,tid,jsonb_build_object('-2','Nested file','-8',parent),other);
    ASSERT NOT r.failed,r.msg::text;
    INSERT INTO pg_temp.a_blob_upload(field_id,clear,data) VALUES(file_id,false,'first');
    CALL a_call_json_save_obj(actor,r,tid,jsonb_build_object('-2','Clear file','-8',parent),original);
    ASSERT NOT r.failed,r.msg::text;
    ident:=(original->>'-1')::uuid;
    INSERT INTO pg_temp.a_blob_upload(field_id,clear,data) VALUES(file_id,false,'second');
    CALL a_call_json_save_obj(actor,r,tid,original,reply);
    ASSERT NOT r.failed AND EXISTS(SELECT FROM a_blob b WHERE b.owner=ident AND b.version=2),r.msg::text;
    original:=reply;
    FOREACH mode IN ARRAY ARRAY['"bad attribute"'::jsonb,'{"clear":true,"forge":true}'::jsonb] LOOP
        trapped:=false;
        BEGIN
            CALL a_call_json_save_obj(actor,r,tid,original,reply,in_params=>mode);
            trapped:=r.failed AND r.msg::text SIMILAR TO '%(Not a blob attribute|Blob versions are managed)%';
        EXCEPTION WHEN OTHERS THEN
            IF SQLERRM NOT LIKE '%Not a blob attribute%' AND SQLERRM NOT LIKE '%Blob versions are managed%' THEN RAISE; END IF;
            trapped:=true;
        END;
        ASSERT trapped,r.msg::text;
        r:=(false,'{}',false);
    END LOOP;
    UPDATE a_type_map SET before_write=ARRAY['event_swp_before','event_swp_later'] WHERE id=tid;
    CALL a_call_json_save_obj(actor,r,tid,original,reply,in_params=>'{"clear":true,"refuse_clear":true}');
    ASSERT r.failed AND r.msg::text LIKE '%SWP OnWrite refusal%',r.msg::text;
    ASSERT EXISTS(SELECT FROM a_blob b WHERE b.owner=ident AND b.version=2 AND data='second'::bytea);
    ASSERT EXISTS(SELECT FROM demo_attachment WHERE ref$=ident AND file$=2);
    r:=(false,'{}',false);
    CALL a_call_json_save_obj(actor,r,tid,original,reply,in_params=>'{"clear":true}');
    ASSERT NOT r.failed AND EXISTS(SELECT FROM demo_attachment WHERE ref$=ident AND file$=3),r.msg::text;
    ASSERT NOT EXISTS(SELECT FROM a_blob b WHERE b.owner=ident);
    UPDATE a_type_map SET before_write=ARRAY['event_swp_before'] WHERE id=tid;
    CALL a_call_json_save_obj(actor,r,tid,reply,original,in_params=>'{"clear":true}');
    ASSERT NOT r.failed AND EXISTS(SELECT FROM demo_attachment WHERE ref$=ident AND file$=3),r.msg::text;
    INSERT INTO pg_temp.a_blob_upload(field_id,clear,data) VALUES(file_id,false,'discard');
    CALL a_call_json_save_obj(actor,r,tid,original,reply,
        in_params=>jsonb_build_object('clear',true,'other',other->>'-1'));
    ASSERT NOT r.failed AND EXISTS(SELECT FROM demo_attachment WHERE ref$=ident AND file$=4),r.msg::text;
    ASSERT NOT EXISTS(SELECT FROM a_blob b WHERE b.owner=ident);
    ASSERT NOT EXISTS(TABLE pg_temp.a_blob_upload);
    ASSERT EXISTS(SELECT FROM a_blob b WHERE b.owner=(other->>'-1')::uuid AND b.version=1 AND b.data='nested'::bytea);
    ASSERT EXISTS(SELECT FROM demo_attachment WHERE ref$=(other->>'-1')::uuid AND version$=(other->>'-16')::int+1);
END $clear$;

-- Exercise the same typed writer with all object subscribers disabled.
-- Keep a_blob_upload present, including during unrelated writes, as in a multipart loader.
DO $direct$
DECLARE
    actor a_ctx:=pg_temp.swp_actor(); r a_result; w demo_warehouse; d demo_purchase_receipt;
    prop demo_sku_property; ident uuid; payload jsonb; saved jsonb; reply jsonb;
    token text; tid text:=(SELECT id FROM a_type_map WHERE type_name='demo_warehouse');
    sku text:=(SELECT id FROM a_type_map WHERE type_name='demo_sku');
    attach text:=(SELECT id FROM a_type_map WHERE type_name='demo_attachment');
BEGIN
    ASSERT to_regclass('pg_temp.a_write_slots') IS NULL;
    UPDATE a_type_map SET before_write='{}',on_write='{}'
      WHERE type_name IN ('demo_warehouse','demo_sku','demo_sku_property','demo_purchase_receipt','demo_attachment');
    ASSERT (SELECT bool_and(cardinality(before_write)=0 AND cardinality(on_write)=0) FROM a_type_map
      WHERE type_name IN ('demo_warehouse','demo_sku','demo_sku_property','demo_purchase_receipt','demo_attachment'));
    ASSERT NOT EXISTS(SELECT FROM pg_proc WHERE pronamespace=current_schema()::regnamespace AND
        proname IN ('a_write_object_candidate','a_save_object_row') AND
        has_function_privilege('r1_runtime',oid,'execute'));
    r.failed:=false;
    ident:=a_uuid_v7(right(tid,4)::a_table_id_domain);
    payload:=jsonb_build_object('-1',ident,'-2','Direct candidate');
    CALL a_call_json_save_obj(actor,r,tid,payload,saved,in_load_mode=>true);
    ASSERT NOT r.failed AND (saved->>'-1')::uuid=ident AND saved->>'-16'='0',r.msg::text;
    CALL a_call_json_save_obj(actor,r,tid,payload,saved,in_load_mode=>true);
    ASSERT NOT r.failed AND saved->>'-16'='1',r.msg::text;
    CALL a_call_json_save_obj(actor,r,tid,payload||'{"-16":0}',reply,in_load_mode=>true);
    ASSERT r.failed AND reply IS NULL AND r.msg::text LIKE '%changed%',r.msg::text;
    r.failed:=false;
    SELECT * INTO STRICT w FROM demo_warehouse WHERE ref$=ident;
    w.version$:=NULL;
    CALL a_call_save_obj(actor,r,w,in_load_mode=>true);
    ASSERT NOT r.failed AND w.ref$=ident AND w.version$=2,r.msg::text;
    CALL a_call_conf_save_obj(actor,r,pg_temp.swp_positional(w,ident::text,NULL),reply,in_load_mode=>true);
    ASSERT NOT r.failed AND (SELECT version$=3 FROM demo_warehouse WHERE ref$=ident),r.msg::text;
    CALL a_call_json_save_obj(actor,r,sku,'{}',saved);
    ASSERT NOT r.failed AND (saved->>'-3')::int>0,r.msg::text;
    ASSERT EXISTS(SELECT FROM a_object_number WHERE object_ref=(saved->>'-1')::uuid AND code_num=(saved->>'-3')::numeric);
    SELECT min(ref$::text) INTO token FROM demo_sku_kind;
    CALL a_call_json_save_obj(actor,r,sku,jsonb_build_object('-7',true,'1',token),reply,in_load_mode=>true);
    ASSERT r.failed AND r.msg::text LIKE '%kind$ is unavailable%',r.msg::text;
    r.failed:=false;
    INSERT INTO pg_temp.a_blob_upload(field_id,clear,data)
        SELECT field_id::integer,false,'direct'::bytea FROM a_type_field_map WHERE owner_id=attach AND field_name='file$';
    CALL a_call_json_save_obj(actor,r,attach,jsonb_build_object('-2','Unbound','-8',saved->'-1'),payload,in_load_mode=>true);
    ASSERT NOT r.failed AND NOT EXISTS(TABLE pg_temp.a_blob_upload),r.msg::text;
    ASSERT EXISTS(SELECT FROM a_blob b WHERE owner=(payload->>'-1')::uuid AND b.version=1 AND b.data='direct'::bytea);
    CALL a_call_json_save_obj(actor,r,attach,payload-'-16',saved,in_load_mode=>true);
    ASSERT NOT r.failed AND (SELECT file$=1 FROM demo_attachment WHERE ref$=(saved->>'-1')::uuid),r.msg::text;
    INSERT INTO pg_temp.a_blob_upload(field_id,clear)
        SELECT field_id::integer,true FROM a_type_field_map WHERE owner_id=attach AND field_name='file$';
    CALL a_call_json_save_obj(actor,r,attach,saved,reply,in_load_mode=>true);
    ASSERT NOT r.failed AND (SELECT file$=2 FROM demo_attachment WHERE ref$=(reply->>'-1')::uuid),r.msg::text;
    ASSERT NOT EXISTS(SELECT FROM a_blob WHERE owner=(reply->>'-1')::uuid);
    SELECT * INTO STRICT d FROM demo_purchase_receipt LIMIT 1;
    d.ref$:=NULL; d.version$:=0; d.posted$:=true; d.is_deleted$:=true;
    CALL a_call_save_obj(actor,r,d,in_load_mode=>true);
    ASSERT r.failed AND r.msg::text LIKE '%marked for deletion%' AND d.ref$ IS NULL,r.msg::text;
    r.failed:=false; d.is_deleted$:=false;
    CALL a_call_save_obj(actor,r,d,in_load_mode=>true);
    ASSERT NOT r.failed AND d.posted$ AND d.version$=0,r.msg::text;
    SELECT * INTO STRICT prop FROM demo_sku_property WHERE type$ IS NOT NULL LIMIT 1;
    prop.ref$:=NULL; prop.version$:=0;
    CALL a_call_save_obj(actor,r,prop,in_load_mode=>true);
    ASSERT NOT r.failed AND prop.version$=0,r.msg::text;
    ASSERT NOT EXISTS (SELECT FROM pg_class WHERE relnamespace=pg_my_temp_schema()
        AND (relname LIKE 'a_write_data_%' OR relname='a_write_slots'));
END $direct$;

-- An empty local plan has no delivery state. Its retired UUID can be reused
-- only by a trusted load at the original address. Exercise each guard in an
-- inner subtransaction so the next case sees the same retired peer.
DO $reload$
DECLARE
    actor a_ctx;
    plan constant text := '1fe71';
    me uuid := a_uuid_v7('fe71');
    remote uuid := a_uuid_v7('fe71');
    scenario text;
    peer_fields jsonb;
BEGIN
    INSERT INTO a_exchange_plan_binding(plan_type_id,plan_table_name,this_node)
        VALUES(plan,'swp_local_nodes',me);
    CREATE TEMP TABLE swp_peer AS SELECT remote AS ref$, 'free'::text AS code$,
        NULL::text AS predefined_name$, false AS is_deleted$, 2 AS sent_no$,
        0 AS received_no$, timestamp '0001-01-01' AS exchange_date$;
    CALL a_exchange_transition(plan,remote,true);
    INSERT INTO a_exchange_peer VALUES(plan,remote,'free','local',NULL);
    CALL a_exchange_retire_node(plan,remote,true,true);
    FOREACH scenario IN ARRAY ARRAY['ordinary','address','configured','history','mapped','channel','rights','content'] LOOP
        BEGIN
            CALL a_exchange_begin_scope(actor,plan,scenario<>'ordinary');
            CASE scenario
            WHEN 'address' THEN UPDATE swp_peer SET code$='changed';
            WHEN 'configured' THEN UPDATE a_exchange_plan_binding SET contract_id='live' WHERE plan_type_id=plan;
            WHEN 'history' THEN INSERT INTO a_exchange_contract VALUES(plan,'past','{}');
            WHEN 'mapped' THEN INSERT INTO a_exchange_node_map VALUES(gen_random_uuid(),plan,remote,'free');
            WHEN 'channel' THEN
                INSERT INTO a_exchange_channel(channel_id,plan_type_id,peer,local_node,local_code,remote_code,
                    contract_id,number_mode,op_id,stage,local_domains)
                    VALUES(gen_random_uuid(),plan,remote,me,'self','free','past','greater',gen_random_uuid(),'closed','{}');
            WHEN 'rights' THEN INSERT INTO a_exchange_acl VALUES(plan,'free',gen_random_uuid(),gen_random_uuid(),'{export}');
            WHEN 'content' THEN INSERT INTO a_exchange_plan_content
                VALUES(plan,'1fe72','swp_member','md_catalog','deny',1,'swp_queue',0,'ref','[]');
            ELSE NULL;
            END CASE;
            UPDATE swp_peer SET sent_no$=0;
            CALL a_exchange_check_node(plan,remote,NULL,'pg_temp.swp_peer','start');
            RAISE EXCEPTION 'Incorrectly restored peer: %', scenario;
        EXCEPTION WHEN raise_exception THEN
            IF SQLERRM<>'exchange_node_protected' THEN RAISE; END IF;
        END;
    END LOOP;
    CALL a_exchange_begin_scope(actor,plan,true);
    CALL a_exchange_check_node(plan,remote,NULL,'pg_temp.swp_peer','start');
    CALL a_exchange_check_node(plan,remote,NULL,'pg_temp.swp_peer','candidate');
    ASSERT EXISTS(SELECT FROM a_exchange_peer WHERE node_ref=remote AND state='retired');
    CALL a_exchange_check_node(plan,remote,NULL,'pg_temp.swp_peer','stored');
    CALL a_exchange_end_scope(plan);
    ASSERT EXISTS(SELECT FROM a_exchange_peer WHERE node_ref=remote AND state='local' AND address='free');
    ASSERT (SELECT sent_no$=2 FROM swp_peer);

    -- A second clear and reload with no candidate relation must protect the
    -- retired address and transfer membership only at the stored stage.
    CALL a_exchange_retire_node(plan,remote,true,true);
    CALL a_exchange_begin_scope(actor,plan,true);
    SELECT to_jsonb(c) INTO STRICT peer_fields FROM swp_peer c;
    BEGIN
        peer_fields:=peer_fields||'{"code$":"changed"}'::jsonb;
        CALL a_exchange_check_node(plan,remote,NULL,NULL,'start',peer_fields);
        RAISE EXCEPTION 'Direct reload changed a retired address';
    EXCEPTION WHEN raise_exception THEN
        IF SQLERRM<>'exchange_node_protected' THEN RAISE; END IF;
    END;
    SELECT to_jsonb(c) INTO STRICT peer_fields FROM swp_peer c;
    CALL a_exchange_check_node(plan,remote,NULL,NULL,'start',peer_fields);
    CALL a_exchange_check_node(plan,remote,NULL,NULL,'candidate',peer_fields);
    ASSERT EXISTS(SELECT FROM a_exchange_peer WHERE node_ref=remote AND state='retired');
    CALL a_exchange_check_node(plan,remote,NULL,NULL,'stored',peer_fields);
    CALL a_exchange_end_scope(plan);
    ASSERT EXISTS(SELECT FROM a_exchange_peer WHERE node_ref=remote AND state='local' AND address='free');
    ASSERT peer_fields->>'sent_no$'='2';
END $reload$;
ROLLBACK;
\echo PASS save parameters, trusted load, ordinary writes, delete, audit and hook rollback
