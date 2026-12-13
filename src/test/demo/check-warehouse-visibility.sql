-- Run on a published local warehouse demo. Test identities and checks share a rolled-back transaction.
BEGIN;
SET LOCAL search_path=demo_typeser,pg_temp;
SET LOCAL typeser.environment='dev';
-- Run the same insert-only manager operation used by the daily-rate example.
CREATE FUNCTION pg_temp.try_storage_rate(ctx a_ctx, warehouse_ref uuid, proposed_rate numeric)
RETURNS boolean LANGUAGE plpgsql AS $rate$
DECLARE
    type_id text := (SELECT id FROM a_type_map WHERE type_name='demo_feat_tariff' AND t_typ='t');
    key jsonb := jsonb_build_object('-13','2072-06-18T00:00:00.000Z','1',warehouse_ref);
    res a_result;
    reply jsonb;
BEGIN
    res.failed := false;
    CALL a_call_www_info_register(ctx,res,jsonb_build_object('type_id',type_id,'operation','create',
        'key',key,'expected',NULL,'candidate',key||jsonb_build_object('2',proposed_rate)),reply);
    RETURN NOT res.failed;
END;
$rate$;

DO $check$
DECLARE
    actor uuid := a_uuid_v7('0001');
    guest uuid := (SELECT id FROM a_auth_user WHERE email='<undefined>');
    west uuid := (SELECT ref$ FROM demo_warehouse WHERE predefined_name$='west$');
    east uuid := (SELECT ref$ FROM demo_warehouse WHERE predefined_name$='east$');
    north uuid := (SELECT ref$ FROM demo_warehouse WHERE predefined_name$='north$');
    south uuid := (SELECT ref$ FROM demo_warehouse WHERE predefined_name$='south$');
    transfer_ref uuid := (SELECT object_ref FROM demo_stock_pack_object WHERE source_key='portal/3');
    own_ref uuid;
    hidden uuid;
    perspective record;
    ctx a_ctx;
    res a_result;
    target a_ctx;
    overview demo_warehouse_overview;
    chosen demo_stock_balance_input;
    stock demo_stock_balance_result;
    print_request demo_print_request;
    packet demo_print_batch;
    attachment uuid;
    administrator uuid := (SELECT id FROM a_auth_user WHERE email='1@localhost');
    warehouse_edit demo_warehouse;
    private_folder demo_warehouse;
    child_warehouse demo_warehouse;
    document_edit demo_purchase_receipt;
    transfer_edit demo_stock_transfer;
    practice_ticket demo_feature_ticket;
    practice_settings demo_practice_settings;
    enum_value demo_payment_kind;
    enum_id text;
    saved_json jsonb;
    count_rows integer;
    exposed boolean;
    removed boolean;
BEGIN
    IF west IS NULL OR east IS NULL OR transfer_ref IS NULL THEN RAISE EXCEPTION 'Publish the Warehouse sample first'; END IF;
    INSERT INTO a_auth_user(id,email,name_from_vendor,dba,corp,dev)
        VALUES(actor,'rel-warehouse-'||actor||'@example.test','Warehouse visitor',false,false,false);
    SELECT object_ref INTO STRICT attachment FROM demo_stock_pack_object WHERE source_key = 'attachment/transfer';
    PERFORM set_config('r1.current_user_ref',administrator::text,true);
    IF NOT EXISTS(SELECT FROM a_blob_read(attachment,1,1,2::smallint,0,1)) THEN
        RAISE EXCEPTION 'The workspace member must be able to read the attachment fixture'; END IF;
    ctx.request_mode := 'www'; ctx.site := a_runtime_site_ref(2::smallint); ctx.real_user_ref := actor; ctx.current_user_ref := actor;
    FOR perspective IN SELECT * FROM (VALUES
        ('warehouse.west@demo.typeser.com',west,east,true),
        ('warehouse.east@demo.typeser.com',east,west,false),
        ('<undefined>',NULL::uuid,west,false)
    ) v(email, permitted, denied, transfer_visible) LOOP
        res.failed := false; res.user_substitution_allowed := false;
        ctx.current_user_ref := actor; ctx.real_user_ref := actor;
        IF perspective.permitted IS NOT NULL THEN
            CALL a_apply_user_substitution(ctx,res,perspective.email,target);
            CALL event_allow_local_substitution(target,res);
            CALL a_require_user_substitution_authorized(target,res,perspective.email);
            IF res.failed OR NOT res.user_substitution_allowed THEN RAISE EXCEPTION 'Manager admission %: %',perspective.email,res.msg; END IF;
            ctx := target;
        ELSE ctx.real_user_ref := guest; ctx.current_user_ref := guest;
        END IF;
        PERFORM set_config('r1.current_user_ref',ctx.current_user_ref::text,true);
        chosen.warehouse$ := coalesce(perspective.permitted,north);
        CALL event_demo_warehouse_overview(ctx,chosen,res,overview);
        IF res.failed THEN RAISE EXCEPTION 'Overview failed: %',res.msg; END IF;
        IF NOT EXISTS(SELECT FROM unnest(overview.warehouses$) WHERE warehouse$=north)
            OR NOT EXISTS(SELECT FROM unnest(overview.warehouses$) WHERE warehouse$=south)
            OR EXISTS(SELECT FROM unnest(overview.warehouses$) WHERE NOT public$ AND warehouse$ IS DISTINCT FROM perspective.permitted)
            OR (perspective.permitted IS NOT NULL AND NOT EXISTS(SELECT FROM unnest(overview.warehouses$) WHERE warehouse$=perspective.permitted))
            THEN RAISE EXCEPTION 'Wrong warehouse cards for %',perspective.email; END IF;
        IF perspective.permitted=west AND NOT EXISTS(SELECT FROM unnest(overview.positions$) WHERE has_minimum$ AND quantity$<minimum$)
            THEN RAISE EXCEPTION 'Missing West deficit'; END IF;
        IF EXISTS (SELECT FROM demo_stock_pack_progress WHERE minimum_documents >= 105) AND (
            EXISTS (SELECT FROM unnest(overview.warehouses$) w WHERE w.shortages$ <= 0 OR w.shortages$ >= w.items$)
            OR (SELECT w.shortages$ FROM unnest(overview.warehouses$) w WHERE w.warehouse$=chosen.warehouse$)
                IS DISTINCT FROM (SELECT count(*) FROM unnest(overview.positions$) WHERE has_minimum$ AND quantity$ < minimum$)
        ) THEN RAISE EXCEPTION 'Warehouse shortage cards disagree with visible stock for %',perspective.email; END IF;
        exposed := a_execute_rls_register_array_query('SELECT EXISTS(SELECT FROM demo_stock_transfer WHERE ref$=$1::uuid)',current_schema(),ARRAY[transfer_ref::text])::boolean;
        IF exposed IS DISTINCT FROM perspective.transfer_visible THEN RAISE EXCEPTION 'Transfer visibility %',perspective.email; END IF;
        FOREACH hidden IN ARRAY CASE WHEN perspective.permitted IS NULL THEN ARRAY[west,east] ELSE ARRAY[perspective.denied] END LOOP
            count_rows := a_execute_rls_register_array_query('SELECT
                (SELECT count(*) FROM demo_purchase_receipt WHERE warehouse$=$1::uuid)+
                (SELECT count(*) FROM demo_sales_invoice WHERE warehouse$=$1::uuid)+
                (SELECT count(*) FROM demo_stock_transfer WHERE warehouse$=$1::uuid OR destination$=$1::uuid)+
                (SELECT count(*) FROM demo_stock_write_off WHERE warehouse$=$1::uuid)+
                (SELECT count(*) FROM demo_warehouse_audit WHERE warehouse$=$1::uuid)+
                (SELECT count(*) FROM demo_minimum_stock WHERE warehouse$=$1::uuid)+
                (SELECT count(*) FROM demo_sku_stock WHERE warehouse$=$1::uuid)+
                (SELECT count(*) FROM demo_sku_stock$balance WHERE warehouse$=$1::uuid)+
                (SELECT count(*) FROM demo_sku_minimum WHERE warehouse$=$1::uuid)+
                (SELECT count(*) FROM demo_sku_minimum$slice_last WHERE warehouse$=$1::uuid)',current_schema(),ARRAY[hidden::text])::int;
            IF count_rows<>0 THEN RAISE EXCEPTION 'Hidden stock visible for %',perspective.email; END IF;
            chosen.warehouse$ := hidden; res.failed := false;
            CALL event_demo_stock_balance(ctx,chosen,res,stock);
            IF NOT res.failed THEN RAISE EXCEPTION 'Private balance accepted for %',perspective.email; END IF;
            SELECT ref$ INTO STRICT own_ref FROM demo_purchase_receipt WHERE warehouse$=hidden ORDER BY date$ LIMIT 1;
            print_request.documents$ := ARRAY[own_ref::demo_warehouse_document_ref]; res.failed := false;
            CALL event_demo_stock_print(ctx,print_request,res,packet);
            IF NOT res.failed THEN RAISE EXCEPTION 'Private print accepted for %',perspective.email; END IF;
        END LOOP;
        IF (a_execute_rls_register_array_query('SELECT count(*) FROM demo_attachment WHERE ref$=$1::uuid',current_schema(),ARRAY[attachment::text])::int = 1) IS DISTINCT FROM perspective.transfer_visible
           OR EXISTS(SELECT FROM a_blob_read(attachment,1,1,2::smallint,0,1)) IS DISTINCT FROM perspective.transfer_visible
        THEN RAISE EXCEPTION 'Manifest metadata and bytes must follow the transfer for %',perspective.email; END IF;
        IF perspective.permitted IS NOT NULL THEN
            IF demo_workspace_member(ctx.current_user_ref) OR a_runtime_write_refusal(ctx) IS NULL THEN
                RAISE EXCEPTION 'A warehouse perspective must be read-only in dev and outside the workspace authors';
            END IF;
            PERFORM set_config('typeser.environment','prod',true);
            IF a_runtime_write_refusal(ctx) IS NULL THEN RAISE EXCEPTION 'Hosted manager is writable'; END IF;
            PERFORM set_config('typeser.environment','dev',true);
        END IF;
    END LOOP;
    INSERT INTO demo_stock_access(ref$,version$,description$,account$,catalogs$,documents$,group$,members$,all_warehouses$,warehouses$)
        SELECT a_uuid_v7(right(id,4)), 0,'Scoped catalog editor',actor,true,false,false,'{}',false,ARRAY[west]::uuid[]
        FROM a_type_map WHERE type_name='demo_stock_access';
    ctx.current_user_ref := actor; ctx.real_user_ref := actor;
    CALL a_set_user_context(ctx);
    SELECT * INTO STRICT warehouse_edit FROM demo_warehouse WHERE ref$=west;
    warehouse_edit.description$ := 'Authorized warehouse edit'; res.failed := false;
    CALL a_call_save_obj(ctx,res,warehouse_edit);
    IF res.failed THEN RAISE EXCEPTION 'Expected a catalog editor to rename a permitted warehouse: %',res.msg; END IF;
    warehouse_edit.public$ := true; res.failed := false;
    CALL a_call_save_obj(ctx,res,warehouse_edit);
    IF NOT res.failed THEN RAISE EXCEPTION 'A scoped editor changed public visibility'; END IF;
    SELECT * INTO STRICT warehouse_edit FROM demo_warehouse WHERE ref$=east;
    warehouse_edit.description$ := 'Unpermitted warehouse edit'; res.failed := false;
    CALL a_call_save_obj(ctx,res,warehouse_edit);
    IF NOT res.failed THEN RAISE EXCEPTION 'A scoped editor changed a warehouse outside the grant'; END IF;
    INSERT INTO demo_stock_access(ref$,version$,description$,group$,account$,members$,catalogs$,documents$,all_warehouses$,warehouses$)
        SELECT a_uuid_v7(right(id,4)),0,'Read-only East group',true,guest,ARRAY[actor]::uuid[],false,false,false,ARRAY[east]::uuid[]
        FROM a_type_map WHERE type_name='demo_stock_access';
    IF NOT demo_warehouse_visible_for(east,actor) THEN RAISE EXCEPTION 'Read group did not expose East'; END IF;
    FOREACH hidden IN ARRAY ARRAY[north,east,(SELECT ref$::uuid FROM demo_warehouse WHERE predefined_name$='operations$')] LOOP
        SELECT * INTO STRICT warehouse_edit FROM demo_warehouse WHERE ref$=hidden;
        warehouse_edit.description$ := 'Outside catalog write scope'; res.failed := false;
        CALL a_call_save_obj(ctx,res,warehouse_edit);
        IF NOT res.failed THEN RAISE EXCEPTION 'A read grant permitted a catalog write'; END IF;
    END LOOP;
    IF pg_temp.try_storage_rate(ctx,west,6) THEN RAISE EXCEPTION 'A catalog-only grant created a storage rate'; END IF;
    UPDATE demo_stock_access SET documents$=true WHERE NOT group$ AND account$=actor;
    IF pg_temp.try_storage_rate(ctx,east,6) OR pg_temp.try_storage_rate(ctx,north,6)
        OR pg_temp.try_storage_rate(ctx,west,0) THEN
        RAISE EXCEPTION 'Storage rates require a scoped write grant and a positive value'; END IF;
    IF NOT pg_temp.try_storage_rate(ctx,west,6) OR pg_temp.try_storage_rate(ctx,west,9) THEN
        RAISE EXCEPTION 'The writable warehouse must accept only the first insert for the effective day'; END IF;
    IF (SELECT rate$ FROM demo_feat_tariff WHERE warehouse$=west AND period$='2072-06-18') IS DISTINCT FROM 6 THEN
        RAISE EXCEPTION 'Duplicate storage rate changed the existing daily value'; END IF;
    SELECT * INTO STRICT document_edit FROM demo_purchase_receipt WHERE warehouse$=north ORDER BY date$ LIMIT 1;
    res.failed := false; CALL a_call_save_obj(ctx,res,document_edit);
    IF NOT res.failed THEN RAISE EXCEPTION 'Public warehouse permitted an out-of-scope document write'; END IF;
    IF (on_resolve_object_capabilities(ctx,'demo_purchase_receipt',document_edit.ref$)->>'mask')::int IS DISTINCT FROM 3 THEN
        RAISE EXCEPTION 'A document outside the write scope did not open read-only'; END IF;
    document_edit.warehouse$ := west;
    res.failed := false; CALL a_call_save_obj(ctx,res,document_edit);
    IF NOT res.failed THEN RAISE EXCEPTION 'An existing document moved out of its original write scope'; END IF;
    SELECT * INTO STRICT transfer_edit FROM demo_stock_transfer WHERE ref$=transfer_ref;
    res.failed := false; CALL a_call_save_obj(ctx,res,transfer_edit);
    IF NOT res.failed THEN RAISE EXCEPTION 'Editing a transfer requires write access at both ends'; END IF;
    -- Use an unposted transfer to distinguish the warehouse check from the posted-document check.
    UPDATE demo_stock_transfer SET posted$=false WHERE ref$=transfer_ref RETURNING * INTO STRICT transfer_edit;
    res.failed := false; CALL a_call_delete_obj(ctx,res,transfer_edit,removed);
    IF NOT res.failed OR removed THEN RAISE EXCEPTION 'Deleting a transfer requires write access at both ends'; END IF;
    IF east=ANY(demo_granted_warehouse_nodes(actor,true)) OR NOT west=ANY(demo_granted_warehouse_nodes(actor,true)) THEN
        RAISE EXCEPTION 'Document access combined write and read-only grants'; END IF;
    SELECT * INTO STRICT enum_value FROM demo_payment_kind LIMIT 1;
    SELECT id INTO STRICT enum_id FROM a_type_map WHERE type_name='demo_payment_kind';
    ctx.current_user_ref := administrator; ctx.real_user_ref := administrator; CALL a_set_user_context(ctx);
    res.failed := false; CALL a_call_save_obj(ctx,res,enum_value);
    IF NOT res.failed THEN RAISE EXCEPTION 'An enum was accepted as a writable object'; END IF;
    res.failed := false; CALL a_call_json_save_obj(ctx,res,enum_id,'{}'::jsonb,saved_json);
    IF NOT res.failed OR saved_json IS NOT NULL THEN RAISE EXCEPTION 'JSON object save admitted an enum'; END IF;
    res.msg := '{}'; res.failed := false;
    CALL a_call_www_save_obj(ctx,res,jsonb_build_object(
        a_www_protocol_field_id('object.request.type'),enum_value.ref$,
        a_www_protocol_field_id('object.request.data'),'{}'::jsonb,
        a_www_protocol_field_id('object.request.views'),'[]'::jsonb,
        a_www_protocol_field_id('object.request.creation_key'),'rv2_enum'),saved_json);
    IF NOT res.failed OR array_to_string(res.msg,' ') NOT LIKE '%type is unavailable for writing%' THEN
        RAISE EXCEPTION 'The WWW object-save entry point must reject enumerations: %',res.msg; END IF;
    private_folder.code$ := ''; private_folder.is_group$ := true; private_folder.public$ := false; private_folder.is_deleted$ := false;
    private_folder.description$ := 'Private receiving department';
    SELECT ref$ INTO STRICT private_folder.parent$ FROM demo_warehouse WHERE predefined_name$='operations$';
    ctx.is_debug := true; res.msg := '{}'; res.failed := false; CALL a_call_save_obj(ctx,res,private_folder);
    IF res.failed OR private_folder.ref$ IS NULL OR NOT demo_warehouse_visible_for(private_folder.ref$,administrator)
        OR demo_warehouse_visible_for(private_folder.ref$,actor) THEN RAISE EXCEPTION 'Wrong visibility of empty folder (ref %, failed %, admin %, editor %): %',private_folder.ref$,res.failed,
                demo_warehouse_visible_for(private_folder.ref$,administrator),demo_warehouse_visible_for(private_folder.ref$,actor),res.msg; END IF;
    UPDATE demo_stock_access SET warehouses$=array_append(warehouses$,private_folder.ref$) WHERE NOT group$ AND account$=actor;
    ctx.current_user_ref := actor; ctx.real_user_ref := actor; CALL a_set_user_context(ctx);
    child_warehouse.is_group$ := false; child_warehouse.is_deleted$ := false; child_warehouse.public$ := false;
    child_warehouse.code$ := 'RV2'; child_warehouse.description$ := 'Receiving warehouse';
    child_warehouse.parent$ := private_folder.ref$;
    res.failed := false; CALL a_call_save_obj(ctx,res,child_warehouse);
    IF res.failed OR child_warehouse.ref$ IS NULL OR NOT demo_warehouse_visible_for(child_warehouse.ref$,actor)
        OR demo_warehouse_visible_for(child_warehouse.ref$,guest) THEN RAISE EXCEPTION 'Scoped creation lost its grant: %',res.msg; END IF;
    ctx.current_user_ref := guest; ctx.real_user_ref := guest; CALL a_set_user_context(ctx);
    IF pg_temp.try_storage_rate(ctx,north,7) OR a_execute_rls_register_array_query(
        'SELECT EXISTS(SELECT FROM demo_feat_tariff WHERE warehouse$=$1::uuid)',current_schema(),ARRAY[west::text])::boolean THEN
        RAISE EXCEPTION 'Guest can write rates or read a private warehouse rate'; END IF;
    IF a_execute_rls_register_array_query('SELECT EXISTS(SELECT FROM demo_stock_access WHERE description$=$1)',
        current_schema(),ARRAY['Read-only East group'])::boolean THEN RAISE EXCEPTION 'A personal account field exposed a group to a nonmember'; END IF;
    practice_ticket.description$ := 'Practice ticket'; practice_ticket.owner$ := north;
    SELECT * INTO STRICT practice_settings FROM demo_practice_settings;
    res.failed := false; CALL a_call_save_obj(ctx,res,practice_ticket);
    IF NOT res.failed THEN RAISE EXCEPTION 'Guest wrote a practice ticket'; END IF;
    res.failed := false; CALL a_call_save_obj(ctx,res,practice_settings);
    IF NOT res.failed THEN RAISE EXCEPTION 'Guest wrote practice settings'; END IF;
    ctx.current_user_ref := administrator; ctx.real_user_ref := administrator; CALL a_set_user_context(ctx);
    res.failed := false; CALL a_call_save_obj(ctx,res,practice_settings);
    IF res.failed THEN RAISE EXCEPTION 'Member could not save practice settings: %',res.msg; END IF;
    FOR perspective IN SELECT * FROM (VALUES (guest,'warehouse.west@demo.typeser.com'),(actor,'1@localhost'),(actor,'<undefined>')) v(real_user,email) LOOP
        ctx.real_user_ref := perspective.real_user; SELECT id INTO STRICT ctx.current_user_ref FROM a_auth_user WHERE email=perspective.email;
        res.failed := false; res.user_substitution_allowed := false;
        CALL event_allow_local_substitution(ctx,res);
        IF res.user_substitution_allowed THEN RAISE EXCEPTION 'Unexpected substitution for %',perspective.email; END IF;
    END LOOP;
END;
$check$;
ROLLBACK;
