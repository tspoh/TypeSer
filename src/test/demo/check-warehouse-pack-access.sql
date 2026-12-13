-- Exercise effective grants and stale loader requests on a fresh or an already populated demo.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL search_path = demo_typeser, pg_temp;
SET LOCAL typeser.environment = 'dev';
DO $access$
DECLARE
    ctx a_ctx;
    req demo_stock_pack_input;
    reply demo_stock_pack_result;
    result a_result;
    actor uuid := a_uuid_v7('0001');
    access_type text := right((SELECT id FROM a_type_map WHERE type_name='demo_stock_access'),4);
    catalog_grant uuid := a_uuid_v7(access_type);
    document_grant uuid := a_uuid_v7(access_type);
    root_folder uuid := (SELECT ref$ FROM demo_warehouse WHERE predefined_name$='operations$');
    bookmark jsonb := (SELECT to_jsonb(p) FROM demo_stock_pack_progress p WHERE singleton);
    unrestricted text;
    restart boolean;
BEGIN
    INSERT INTO a_auth_user(id,email,name_from_vendor,dba,corp,dev)
        VALUES(actor,actor || '@example.test','Pack editor',false,true,false);
    ctx.current_user_ref := actor;
    ctx.real_user_ref := actor;
    ctx.site := a_runtime_site_ref(2::smallint);
    CALL a_set_user_context(ctx);
    SELECT ref$ INTO STRICT req.pack$ FROM demo_stock_pack_size WHERE predefined_name$='large$';
    -- Catalog access comes directly from the account, document+finance access from a group.
    INSERT INTO demo_stock_access(ref$,version$,description$,account$,group$,members$,catalogs$,documents$,finance$,all_warehouses$,warehouses$)
        VALUES(catalog_grant,0,'Catalog grant',actor,false,'{}',true,false,false,false,ARRAY[root_folder]),
              (document_grant,0,'Document grant',actor,true,ARRAY[actor],false,true,true,false,ARRAY[root_folder]);
    FOREACH unrestricted IN ARRAY ARRAY['neither','documents','catalogs','both'] LOOP
        UPDATE demo_stock_access SET all_warehouses$ = unrestricted IN ('both','catalogs') WHERE ref$=catalog_grant;
        UPDATE demo_stock_access SET all_warehouses$ = unrestricted IN ('both','documents') WHERE ref$=document_grant;
        result.failed := false;
        CALL event_demo_stock_pack_status(ctx,req,result,reply);
        IF result.failed OR reply.can_load$ IS DISTINCT FROM (unrestricted='both') THEN
            RAISE EXCEPTION 'Wrong pack permission for unrestricted % grants',unrestricted; END IF;
        IF unrestricted='both' THEN CONTINUE; END IF;
        FOREACH restart IN ARRAY ARRAY[false,true] LOOP
            req.restart_minimums$ := restart;
            result.failed := false;
            CALL event_demo_stock_pack_load(ctx,req,result,reply);
            IF NOT result.failed OR position('for all warehouses' IN result.msg::text)=0 OR
               (SELECT to_jsonb(p) FROM demo_stock_pack_progress p WHERE singleton) IS DISTINCT FROM bookmark THEN
                RAISE EXCEPTION 'Scoped grant could load or rebuild the pack: %',result.msg; END IF;
        END LOOP;
    END LOOP;
    -- A small-pack tab may have been open before a second session started the large pack.
    INSERT INTO demo_stock_pack_progress(singleton,start_date,small_kinds,large_kinds,documents,minimum_documents)
        VALUES(true,'2025-02-01',20,20,10000,8)
        ON CONFLICT(singleton) DO UPDATE SET large_kinds=20, minimum_documents=8;
    SELECT ref$ INTO STRICT req.pack$ FROM demo_stock_pack_size WHERE predefined_name$='small$';
    req.restart_minimums$ := false;
    result.failed := false;
    CALL event_demo_stock_pack_load(ctx,req,result,reply);
    IF NOT result.failed OR position('Select the large pack' IN result.msg::text)=0 OR
       (SELECT minimum_documents FROM demo_stock_pack_progress WHERE singleton) <> 8 THEN
        RAISE EXCEPTION 'A stale small-pack request changed a paused large pack'; END IF;
END $access$;
ROLLBACK;
\echo PASS warehouse pack grants, rebuild rights and stale small-pack requests
