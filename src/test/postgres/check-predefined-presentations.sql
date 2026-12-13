-- Run on a disposable Warehouse demo database with pg_temp.shadow_publication(source jsonb)
-- holding the canonical payload produced by check-demo-model, as in check-shadow-presentations.sql.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL search_path = demo_typeser, app, pg_temp;
SET LOCAL typeser.environment = 'dev';
DO $test$
DECLARE
    actor a_ctx;
    result a_result;
    answer jsonb;
    payload jsonb := (SELECT source FROM pg_temp.shadow_publication);
    warehouse_index integer;
    seed jsonb;
    north_ref uuid;
    hidden uuid;
    new_ref uuid;
    property_ref uuid;
BEGIN
    SELECT id INTO STRICT actor.current_user_ref FROM a_auth_user WHERE email = '1@localhost' AND dba;
    actor.real_user_ref := actor.current_user_ref;
    actor.site := a_runtime_site_ref(0::smallint);
    actor.request_mode := 'dba';
    actor.proc := 'conf-save';
    result.failed := false;
    CALL a_set_user_context(actor);
    SELECT ref$ INTO STRICT north_ref FROM demo_warehouse WHERE predefined_name$ = 'north$';
    SELECT ref$ INTO STRICT hidden FROM demo_warehouse WHERE predefined_name$ = 'south$';
    UPDATE demo_warehouse SET description$ = 'Renamed by user', public$ = false, version$ = 17 WHERE ref$ = north_ref;
    UPDATE demo_sku_property SET description$ = 'Shelf life in storage', version$ = 12 WHERE predefined_name$ = 'shelf_life$';
    -- Simulate a previously published table-backed definition at the same stable form field ID.
    UPDATE md_dynamic_view SET custom_query$ = false, query_text$ = '-- former definition'
     WHERE ref$ = '00000000-0000-0000-0000-000109cbffec';
    UPDATE demo_payment_kind SET description$ = 'Old enum caption' WHERE predefined_name$ = 'customer_payment$';
    SELECT ord::int - 1, node->'predefined_values'->0 INTO STRICT warehouse_index, seed
      FROM jsonb_array_elements(payload->'types') WITH ORDINALITY rows(node, ord)
     WHERE node->>'new_name' = 'demo_warehouse' AND node->>'t_typ' = 't';
    new_ref := ('00000000-0000-0000-0000-000000aa' || right(north_ref::text,4))::uuid;
    seed := jsonb_build_object('ref', new_ref, 'fields', (seed->'fields') ||
        jsonb_build_object('-15','publication_probe$', '-2','Fresh warehouse', '1',true, '-3','QAZ'));
    payload := jsonb_insert(payload, ARRAY['types',warehouse_index::text,'predefined_values','-1'],seed,true);
    CALL a_call_conf(actor,result,payload,answer);
    IF result.failed THEN RAISE EXCEPTION 'Save to PG failed: %', result.msg; END IF;
    ASSERT EXISTS (SELECT FROM demo_warehouse WHERE ref$ = new_ref AND predefined_name$ = 'publication_probe$' AND description$ = 'Fresh warehouse' AND public$);
    ASSERT EXISTS (SELECT FROM demo_warehouse WHERE ref$ = north_ref AND predefined_name$ = 'north$' AND description$ = 'Renamed by user' AND NOT public$ AND version$ = 17);
    ASSERT EXISTS (SELECT FROM demo_sku_property WHERE predefined_name$ = 'shelf_life$' AND description$ = 'Shelf life in storage' AND version$ = 12);
    ASSERT EXISTS (SELECT FROM md_dynamic_view WHERE ref$ = '00000000-0000-0000-0000-000109cbffec'
        AND custom_query$ AND query_text$ LIKE '%FROM demo_sku s%' AND main_table$ = right((SELECT id FROM a_type_map WHERE type_name = 'demo_sku' AND t_typ = 't'), 4));
    ASSERT EXISTS (SELECT FROM demo_payment_kind WHERE predefined_name$ = 'customer_payment$' AND description$ = 'Customer payment');

    -- The exact request made by a cold field must return only the allowed projection.
    CREATE POLICY enum_test_read ON demo_warehouse FOR SELECT TO r1_runtime USING (true);
    CREATE POLICY enum_test_hide ON demo_warehouse AS RESTRICTIVE FOR SELECT TO r1_runtime USING (predefined_name$ <> 'south$');
    actor.site := a_runtime_site_ref(2::smallint);
    actor.request_mode := 'corp';
    CALL a_set_user_context(actor);
    CALL a_call_www_choice(actor,result,jsonb_build_object('type',right(north_ref::text,4),'text','',
        'parameters',jsonb_build_array(jsonb_build_object('name','Filter.ref$','target',3446,'type',3446,
        'path',jsonb_build_array(-1),'list',true,'values',jsonb_build_array(jsonb_build_array(0,north_ref),jsonb_build_array(0,hidden))))),answer);
    IF result.failed THEN RAISE EXCEPTION 'Presentation read failed: %', result.msg; END IF;
    ASSERT answer->'rows' = jsonb_build_array(jsonb_build_object('-1',north_ref,'-2','Renamed by user','-16',17)), answer::text;
    ASSERT answer->'more' = 'false'::jsonb;

    SELECT ref$ INTO STRICT property_ref FROM demo_sku_property WHERE predefined_name$ = 'shelf_life$';
    CREATE POLICY enum_test_property_read ON demo_sku_property FOR SELECT TO r1_runtime USING (true);
    -- Earlier characteristic publications can display the name without including it in the search index.
    UPDATE a_type_field_map SET included_in_representation = false WHERE owner_id = '1' || right(property_ref::text,4) AND field_id = '-2';
    CALL a_call_www_choice(actor,result,jsonb_build_object('type',right(property_ref::text,4),'text','','predefined_description',true,
        'parameters',jsonb_build_array(jsonb_build_object('name','Filter.ref$','target',3449,'type',3449,
        'path',jsonb_build_array(-1),'list',true,'values',jsonb_build_array(jsonb_build_array(0,property_ref))))),answer);
    IF result.failed THEN RAISE EXCEPTION 'Characteristic presentation read failed: %', result.msg; END IF;
    ASSERT answer->'rows' = jsonb_build_array(jsonb_build_object('-1',property_ref,'-2','Shelf life in storage','-16',12)), answer::text;
END $test$;
ROLLBACK;
