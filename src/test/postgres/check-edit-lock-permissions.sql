-- Exercise the published application as two ordinary, authenticated users.
BEGIN;
SET LOCAL search_path=demo_typeser,pg_temp;
SET LOCAL plpgsql.check_asserts=on;
SET LOCAL typeser.environment='dev';

CREATE FUNCTION pg_temp.session(actor uuid) RETURNS a_ctx LANGUAGE plpgsql AS $$
DECLARE ctx a_ctx; site_number smallint;
BEGIN
    ctx.current_user_ref:=actor; ctx.real_user_ref:=actor;
    SELECT ref$ INTO STRICT ctx.site FROM app_site WHERE predefined_name$='app$';
    SELECT i INTO STRICT site_number FROM generate_series(1,7) i WHERE a_runtime_site_ref(i::smallint)=ctx.site;
    ctx.session_id:=a_uuid_v7('0002'); ctx.request_mode:='www'; ctx.proc:='edit_lock';
    INSERT INTO a_auth_session(id,owner,site_id,token_hash,expire,version)
      VALUES(ctx.session_id,actor,site_number,sha256(uuid_send(ctx.session_id)),now()+interval '1 hour',0);
    RETURN ctx;
END $$;
CREATE FUNCTION pg_temp.edit(ctx a_ctx, form uuid, op text, target jsonb, expected boolean)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE r a_result; info jsonb;
BEGIN
    CALL a_set_user_context(ctx);
    r.failed:=false;
    CALL a_call_www_edit_lock(ctx,r,jsonb_build_object('operation',op,'form_id',form)||target,info);
    ASSERT (NOT coalesce(r.failed,false))=expected, format('%s expected %s, got %s',op,expected,r.msg);
    IF op='lock' AND expected THEN ASSERT info->>'locked'='true'; END IF;
END $$;
DO $test$
DECLARE reader a_ctx; editor a_ctx; manager uuid; form uuid:=gen_random_uuid(); other_form uuid:=gen_random_uuid();
    item jsonb; west jsonb; east jsonb; wid uuid; eid uuid;
    tid text; sku_id text; item_ref uuid; version_before bigint;
    r a_result; info jsonb; mask integer;
BEGIN
    SELECT ref$ INTO STRICT wid FROM demo_warehouse WHERE predefined_name$='west$';
    SELECT ref$ INTO STRICT eid FROM demo_warehouse WHERE predefined_name$='east$';
    SELECT ref$ INTO STRICT item_ref FROM demo_sku WHERE predefined_name$='oats$';
    SELECT id INTO STRICT manager FROM a_auth_user WHERE email='warehouse.west@demo.typeser.com';
    reader:=pg_temp.session(manager);
    INSERT INTO a_auth_user(id,email,name_from_vendor,version) VALUES(a_uuid_v7('0001'),'lock-editor@example.test','Warehouse editor',0)
        RETURNING id INTO manager;
    INSERT INTO app_user(ref$,description$,version$) VALUES(manager,'Warehouse editor',0);
    editor:=pg_temp.session(manager);
    INSERT INTO demo_stock_access(ref$,version$,description$,account$,group$,members$,catalogs$,documents$,all_warehouses$,warehouses$)
        SELECT a_uuid_v7(right(id,4)::a_table_id_domain),0,'West editing',manager,false,'{}',true,true,false,ARRAY[wid]
          FROM a_type_map WHERE type_name='demo_stock_access' AND t_typ='t';
    UPDATE demo_warehouse SET public$=true WHERE ref$ IN (wid,eid);
    SELECT id INTO STRICT sku_id FROM a_type_map WHERE type_name='demo_sku' AND t_typ='t';
    SELECT id INTO STRICT tid FROM a_type_map WHERE type_name='demo_feat_tariff' AND t_typ='t';
    SELECT version$ INTO STRICT version_before FROM demo_sku WHERE ref$=item_ref;
    item:=jsonb_build_object('type_id',sku_id,'key',item_ref,'version',version_before);
    INSERT INTO demo_feat_tariff(period$,warehouse$,rate$) VALUES ('2077-02-03',wid,3),('2077-02-03',eid,4);
    west:=jsonb_build_object('type_id',tid,'key',jsonb_build_object('-13','2077-02-03','1',wid));
    east:=jsonb_set(west,'{key,1}',to_jsonb(eid));
    CALL a_set_user_context(reader);
    mask:=(a_capabilities(reader)->'types'->>(('x'||right(sku_id,4))::bit(16)::int)::text)::int;
    ASSERT (mask & 1)=1 AND (mask & 4)=0;
    r.failed:=false; CALL a_call_json_info_register_editor(reader,r,tid,'load',west->'key',NULL,NULL,info);
    ASSERT NOT r.failed AND jsonb_array_length(info->'rows')=1;
    PERFORM pg_temp.edit(reader,form,'lock',item,false);
    PERFORM pg_temp.edit(reader,form,'lock',west,false);
    ASSERT NOT EXISTS(SELECT FROM a_edit_lock WHERE session_id=reader.session_id);
    PERFORM pg_temp.edit(editor,other_form,'lock',item,true);
    PERFORM pg_temp.edit(editor,other_form,'lock',west,true);
    CALL a_set_user_context(editor);
    r.failed:=false; CALL a_call_json_info_register_editor(editor,r,tid,'load',east->'key',NULL,NULL,info);
    ASSERT NOT r.failed AND jsonb_array_length(info->'rows')=1;
    PERFORM pg_temp.edit(editor,other_form,'lock',east,false);
    PERFORM pg_temp.edit(editor,other_form,'renew','{}',true);
    UPDATE demo_stock_access SET catalogs$=false,documents$=false WHERE account$=manager;
    PERFORM pg_temp.edit(editor,other_form,'renew','{}',false);
    PERFORM pg_temp.edit(editor,other_form,'unlock','{}',true);
    ASSERT NOT EXISTS(SELECT FROM a_edit_lock WHERE session_id=editor.session_id);
    ASSERT version_before=(SELECT version$ FROM demo_sku WHERE ref$=item_ref);
END $test$;
ROLLBACK;
