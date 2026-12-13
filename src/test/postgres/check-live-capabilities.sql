-- Isolated published Tasks fixture. All test grants and policy overrides roll back.
BEGIN;
SET LOCAL search_path = demo_typeser, pg_temp;
SET LOCAL typeser.environment = 'dev';
SET LOCAL client_min_messages = warning;

CREATE TABLE capability_policy_probe (id int);
GRANT SELECT, INSERT, UPDATE, DELETE ON capability_policy_probe TO r1_runtime;
ALTER TABLE capability_policy_probe ENABLE ROW LEVEL SECURITY;
CREATE POLICY check_only ON capability_policy_probe FOR ALL TO r1_runtime WITH CHECK (id>0);
DO $$ BEGIN
    ASSERT NOT a_capability_can_read('capability_policy_probe'::regclass);
    ASSERT a_capability_register_write('capability_policy_probe'::regclass,'a');
    ASSERT NOT a_capability_register_write('capability_policy_probe'::regclass,'w');
    ASSERT NOT a_capability_register_write('capability_policy_probe'::regclass,'d');
END $$;
CREATE POLICY read_positive ON capability_policy_probe FOR SELECT TO r1_runtime USING (id>0);
CREATE POLICY restrict_check ON capability_policy_probe AS RESTRICTIVE FOR ALL TO r1_runtime WITH CHECK (id<100);
DO $$ BEGIN
    ASSERT a_capability_can_read('capability_policy_probe'::regclass);
    ASSERT NOT a_capability_can_read('capability_policy_probe'::regclass,true);
END $$;
INSERT INTO capability_policy_probe VALUES (42);
DO $$ BEGIN ASSERT a_capability_can_read('capability_policy_probe'::regclass,true); END $$;

-- Public sample requests can be visible in a populated installation. Give the
-- test identity an author-only view so the empty and visible states are deterministic.
CREATE POLICY capability_request_author ON demo_request AS RESTRICTIVE FOR SELECT TO r1_runtime
    USING (requested_by$=nullif(current_setting('typeser.capability_test_author',true),'')::uuid);
DO $test$
DECLARE
    actor a_ctx;
    administrator a_ctx;
    access_group demo_stock_access;
    document_id text;
    sku_id text;
    request_id text;
    snapshot jsonb;
    previous jsonb;
    response jsonb;
    template_code int;
    ref uuid;
    before_version integer;
    result a_result;
BEGIN
    actor.current_user_ref := a_uuid_v7('0001');
    PERFORM set_config('typeser.capability_test_author',actor.current_user_ref::text,true);
    INSERT INTO a_auth_user(id,email,name_from_vendor,version) VALUES (actor.current_user_ref,'cap-clerk@example.test','Capabilities clerk',0);
    INSERT INTO app_user(ref$,description$,version$) VALUES (actor.current_user_ref,'Capabilities clerk',0);
    actor.real_user_ref := actor.current_user_ref;
    actor.site := a_runtime_site_ref(2::smallint);
    actor.request_mode := 'dev';
    CALL a_set_user_context(actor);
    SELECT (('x'||right(id,4))::bit(16)::int)::text INTO STRICT document_id FROM a_type_map WHERE type_name='demo_purchase_receipt' AND t_typ='t';
    SELECT (('x'||right(id,4))::bit(16)::int)::text INTO STRICT sku_id FROM a_type_map WHERE type_name='demo_sku' AND t_typ='t';
    SELECT (('x'||right(id,4))::bit(16)::int)::text INTO STRICT request_id FROM a_type_map WHERE type_name='demo_request' AND t_typ='t';
    snapshot := a_capabilities(actor);
    SELECT ref$ INTO STRICT ref FROM demo_feat_work_entry WHERE author$=demo_work_sample_author() LIMIT 1;
    ASSERT (on_resolve_object_capabilities(actor,'demo_feat_work_entry',ref)->>'mask')::int=3;
    IF (snapshot->'types'->>request_id)::int IS DISTINCT FROM 1 OR a_capability_can_read('demo_request'::regclass,true) THEN
        RAISE EXCEPTION 'An empty conditional list must remain accessible without admitting server-owned output';
    END IF;
    SELECT min(code) INTO STRICT template_code FROM a_print_template_site WHERE site=actor.site;
    ASSERT template_code IS NOT NULL;
    UPDATE a_print_template_site SET owner_code=request_id::int WHERE site=actor.site AND code=template_code;
    result.failed := false;
    CALL a_call_print_template(actor,result,jsonb_build_object('action','read','code',template_code),response);
    ASSERT result.failed AND response IS NULL;
    INSERT INTO demo_request(ref$,version$,description$,requested_by$,state$)
        VALUES(a_uuid_v7(right((SELECT id FROM a_type_map WHERE type_name='demo_request'),4)::a_table_id_domain),0,'Visible request',actor.current_user_ref,(SELECT ref$ FROM demo_request_state LIMIT 1));
    result := NULL; result.failed := false;
    CALL a_call_print_template(actor,result,jsonb_build_object('action','read','code',template_code),response);
    ASSERT NOT result.failed AND response->'data' ? 'source';
    snapshot := a_capabilities(actor);
    IF (snapshot->'types'->>document_id)::int IS DISTINCT FROM 1 OR (snapshot->'types'->>sku_id)::int IS DISTINCT FROM 1 OR
        (snapshot->'types'->>request_id)::int IS DISTINCT FROM 1 OR (snapshot->>'system')::int IS DISTINCT FROM 5 THEN
        RAISE EXCEPTION 'Unprivileged access projection is incorrect: %', snapshot;
    END IF;
    IF a_capabilities(actor,snapshot->>'epoch') <> jsonb_build_object('epoch',snapshot->>'epoch') THEN
        RAISE EXCEPTION 'An unchanged epoch must return only its token';
    END IF;
    SELECT ref$,version$ INTO STRICT ref,before_version FROM demo_purchase_receipt
        WHERE posted$ AND demo_stock_period_closed(ref$,date$,warehouse$,NULL) LIMIT 1;
    result.failed := false;
    CALL a_call_www_get_obj(actor,result,jsonb_build_object('1',ref),response);
    IF result.failed OR (response->'4'->>'mask')::int IS DISTINCT FROM 3 OR response->'4'->>'reason' IS NULL THEN
        RAISE EXCEPTION 'Closed period object lacks the expected restrictions: %, %',result.msg,response->'4';
    END IF;
    CALL a_call_www_save_obj(actor,result,jsonb_build_object('1',ref,'2',response->'1','3','[]'::jsonb,'4',NULL),response);
    IF NOT result.failed OR array_to_string(result.msg,' ') NOT LIKE '%Warehouse document permission is required%' OR
        (SELECT version$ FROM demo_purchase_receipt WHERE ref$=ref) <> before_version THEN
        RAISE EXCEPTION 'Direct write did not enforce the warehouse permission: %',result.msg;
    END IF;
    -- Grant by group, then revoke by removing the member. Existing sessions observe each commit token.
    administrator := actor;
    SELECT id INTO STRICT administrator.real_user_ref FROM a_auth_user WHERE email='1@localhost' AND dba;
    administrator.current_user_ref := administrator.real_user_ref;
    CALL a_set_user_context(administrator);
    access_group.version$:=0; access_group.description$:='Capabilities test group';
    access_group.catalogs$:=false; access_group.documents$:=true; access_group.group$:=true;
    access_group.all_warehouses$:=true; access_group.warehouses$:='{}';
    access_group.members$:=ARRAY[actor.current_user_ref::app_user$_ref];
    result:=NULL; result.failed:=false;
    CALL a_call_save_obj(administrator,result,access_group);
    IF result.failed THEN RAISE EXCEPTION 'Cannot create access group: %',result.msg; END IF;
    CALL a_set_user_context(actor);
    previous := snapshot;
    snapshot := a_capabilities(actor,previous->>'epoch');
    IF (snapshot->'types'->>document_id)::int IS DISTINCT FROM 127 OR (snapshot->'types'->>sku_id)::int IS DISTINCT FROM 1 THEN
        RAISE EXCEPTION 'Group grant failed: %',snapshot;
    END IF;
    result := NULL; result.failed := false;
    CALL a_call_www_get_obj(actor,result,jsonb_build_object('1',ref),response);
    CALL a_call_www_save_obj(actor,result,jsonb_build_object('1',ref,'2',response->'1','3','[]'::jsonb,'4',NULL),response);
    IF NOT result.failed OR array_to_string(result.msg,' ') NOT LIKE '%later posted audit%' OR
        (SELECT version$ FROM demo_purchase_receipt WHERE ref$=ref) <> before_version THEN
        RAISE EXCEPTION 'A type grant bypassed the closed period: %',result.msg;
    END IF;
    CALL a_set_user_context(administrator);
    access_group.members$:=ARRAY[]::app_user$_ref[];
    result:=NULL; result.failed:=false;
    CALL a_call_save_obj(administrator,result,access_group);
    IF result.failed THEN RAISE EXCEPTION 'Cannot remove the group member: %',result.msg; END IF;
    CALL a_set_user_context(actor);
    previous := snapshot;
    snapshot := a_capabilities(actor,previous->>'epoch');
    IF (snapshot->'types'->>document_id)::int IS DISTINCT FROM 1 THEN RAISE EXCEPTION 'Revocation failed'; END IF;
    INSERT INTO demo_request_permission(user$,can_edit_requests$) VALUES (actor.current_user_ref,true);
    PERFORM a_invalidate_capabilities();
    snapshot := a_capabilities(actor,snapshot->>'epoch');
    IF ((snapshot->'types'->>request_id)::int & 6) IS DISTINCT FROM 6 THEN RAISE EXCEPTION 'Request grant failed'; END IF;
    UPDATE demo_request_permission SET can_edit_requests$=false WHERE user$=actor.current_user_ref;
    PERFORM a_invalidate_capabilities();
    snapshot := a_capabilities(actor,snapshot->>'epoch');
    IF (snapshot->'types'->>request_id)::int IS DISTINCT FROM 1 THEN RAISE EXCEPTION 'Request revocation failed'; END IF;
    SELECT id INTO STRICT actor.current_user_ref FROM a_auth_user WHERE email='<undefined>';
    actor.real_user_ref := actor.current_user_ref;
    CALL a_set_user_context(actor);
    snapshot := a_capabilities(actor,snapshot->>'epoch');
    IF (snapshot->'types'->>request_id)::int IS DISTINCT FROM 1 OR (snapshot->'types'->>document_id)::int IS DISTINCT FROM 1
        OR a_capability_can_read('demo_request'::regclass,true) THEN
        RAISE EXCEPTION 'Guest must see read-only lists without access to personal requests';
    END IF;
    ASSERT (snapshot->'types'->>(SELECT (('x'||right(id,4))::bit(16)::int)::text FROM a_type_map WHERE type_name='demo_feat_work_entry'))::int=1;
END
$test$;

-- Exercise the platform defaults independently of the demo hook.
CREATE TABLE capability_register_fixture(value int);
GRANT SELECT, INSERT, UPDATE, DELETE ON capability_register_fixture TO r1_runtime;
ALTER TABLE capability_register_fixture ENABLE ROW LEVEL SECURITY;
CREATE POLICY fixture_all ON capability_register_fixture TO r1_runtime USING (true) WITH CHECK (true);
CREATE POLICY fixture_restrict_update ON capability_register_fixture AS RESTRICTIVE FOR UPDATE TO r1_runtime USING (true) WITH CHECK (false);
DO $policy$
BEGIN
    IF NOT a_capability_can_read('capability_register_fixture'::regclass)
        OR NOT a_capability_register_write('capability_register_fixture'::regclass,'a')
        OR NOT a_capability_register_write('capability_register_fixture'::regclass,'d')
        OR a_capability_register_write('capability_register_fixture'::regclass,'w') THEN
        RAISE EXCEPTION 'A restrictive UPDATE check must disable only edit';
    END IF;
END $policy$;
CALL a_reset_capability_hooks();
DELETE FROM a_capability_command;
INSERT INTO a_capability_command VALUES (a_runtime_site_ref(2::smallint),517,true);
DO $defaults$
DECLARE actor a_ctx; snapshot jsonb; row record; actual int;
BEGIN
    SELECT id INTO STRICT actor.current_user_ref FROM a_auth_user WHERE email='1@localhost';
    actor.real_user_ref := actor.current_user_ref; actor.site := a_runtime_site_ref(2::smallint);
    snapshot := a_capabilities(actor);
    IF snapshot->'object_types' IS DISTINCT FROM '[]'::jsonb THEN RAISE EXCEPTION 'Unexpected default object types'; END IF;
    FOR row IN SELECT t.*,m.before_delete,m.class_oid FROM a_reference_tables() t JOIN a_type_map m USING(id) LOOP
        actual := (snapshot->'types'->>(('x'||right(row.id,4))::bit(16)::int)::text)::int;
        IF actor.site=ANY(row.sites) AND NOT a_capability_can_read(row.class_oid) THEN
            IF actual IS DISTINCT FROM 0 THEN RAISE EXCEPTION 'RLS-hidden type %',row.table_name; END IF;
        ELSIF actor.site=ANY(row.sites) THEN
            IF actual IS NULL OR (actual & 1)=0 OR ((actual & 16)<>0) <> (coalesce(cardinality(row.before_delete),0)>0 OR (row.kind='md_independent_info_register' AND a_capability_register_write(row.class_oid,'d'))) OR
               ((actual & 8)<>0) <> row.marked THEN RAISE EXCEPTION 'Wrong structural defaults for %',row.table_name; END IF;
        ELSIF actual IS NOT NULL THEN RAISE EXCEPTION 'Unexpected type outside this site'; END IF;
    END LOOP;
    IF snapshot->'commands' <> '{"517":1}'::jsonb OR snapshot->>'system' <> '15' THEN RAISE EXCEPTION 'Default commands/system'; END IF;
    actor.site := a_runtime_site_ref(1::smallint);
    IF a_capabilities(actor)->'commands' <> '{}'::jsonb THEN RAISE EXCEPTION 'Command crossed a site boundary'; END IF;
END
$defaults$;
SET LOCAL typeser.environment = 'qa';
DO $guest$
DECLARE actor a_ctx; mask int;
BEGIN
    SELECT id INTO STRICT actor.current_user_ref FROM a_auth_user WHERE email='<undefined>';
    actor.real_user_ref := actor.current_user_ref;
    actor.site := a_runtime_site_ref(2::smallint);
    actor.request_mode := 'www';
    CALL a_set_user_context(actor);
    mask := (a_capabilities(actor)->>'system')::int;
    IF (mask & 11) IS DISTINCT FROM 1 THEN
        RAISE EXCEPTION 'A guest can browse All functions, but cannot delete marked objects or rebuild totals';
    END IF;
END $guest$;
DO $compaction$
DECLARE horizon bigint:=pg_snapshot_xmin(pg_current_snapshot())::text::bigint;
BEGIN
    DELETE FROM a_capability_change;
    INSERT INTO a_capability_change(transaction_id,revision)
        SELECT (horizon-4+i)::text::xid8,i FROM generate_series(1,3) i;
    PERFORM a_invalidate_capabilities();
    IF (SELECT array_agg(revision ORDER BY revision) FROM a_capability_change WHERE transaction_id<pg_snapshot_xmin(pg_current_snapshot()))
        IS DISTINCT FROM ARRAY[3::bigint] OR NOT EXISTS (SELECT FROM a_capability_change WHERE transaction_id=pg_current_xact_id()) THEN
        RAISE EXCEPTION 'Compaction must keep the newest settled revision and the active transaction';
    END IF;
END $compaction$;
ROLLBACK;
