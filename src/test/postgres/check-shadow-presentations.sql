-- Load pg_temp.shadow_publication(source jsonb) with the Warehouse Save to PG payload
-- from check-demo-model in this connection, against a disposable publication.
BEGIN;
SET LOCAL search_path=demo_typeser,app,pg_temp;
DO $test$
DECLARE
    ctx a_ctx;
    result a_result;
    response jsonb;
    payload jsonb := (SELECT source FROM pg_temp.shadow_publication);
    type_index integer;
    old_presentation oid := 'presentation(demo_uom)'::regprocedure;
    old_count bigint := (SELECT count(*) FROM demo_uom);
BEGIN
    SELECT ord::int-1 INTO STRICT type_index FROM jsonb_array_elements(payload->'types') WITH ORDINALITY t(value,ord)
        WHERE value->>'new_name'='demo_uom';
    payload := jsonb_insert(payload, ARRAY['types',type_index::text,'attributes','-1'],
        '{"typ":"a","id":301,"new_name":"probe_quantity$","new_type":"1ffd8"}',true);
    SELECT id INTO STRICT ctx.current_user_ref FROM a_auth_user WHERE email='1@localhost' AND dba;
    ctx.real_user_ref:=ctx.current_user_ref; ctx.site:=a_runtime_site_ref(0::smallint); ctx.request_mode:='dba';
    ctx.proc:='conf-save'; result.failed:=false;
    CALL a_set_user_context(ctx);
    -- The same physical column is protected on an unrelated table and may be removed
    -- with a registered table retired by the publication.
    CREATE TEMP TABLE shadow_unmanaged_probe(stored demo_uom[]);
    BEGIN
        CALL a_call_conf(ctx,result,payload,response);
        IF NOT result.failed THEN RAISE EXCEPTION 'An unmanaged dependency was accepted'; END IF;
        IF result.msg::text NOT LIKE '%PROTECTED_DEPENDENCY: changed type -> shadow_unmanaged_probe.stored%' THEN
            RAISE EXCEPTION 'Unexpected publication error: %',result.msg;
        END IF;
        RAISE SQLSTATE 'P1001' USING MESSAGE='Roll back the rejected publication';
    EXCEPTION WHEN SQLSTATE 'P1001' THEN NULL;
    WHEN raise_exception THEN
        IF SQLERRM NOT LIKE 'PROTECTED_DEPENDENCY: changed type -> shadow_unmanaged_probe.stored%' THEN RAISE; END IF;
    END;
    result := NULL;
    result.failed := false;
    DROP TABLE pg_temp.shadow_unmanaged_probe;
    CREATE VIEW shadow_view_base AS SELECT 1 AS value;
    CREATE MATERIALIZED VIEW shadow_materialized AS SELECT value FROM shadow_view_base;
    CREATE VIEW shadow_view_leaf AS SELECT value FROM shadow_materialized;
    CREATE VIEW aaa_shadow_root AS SELECT 2 AS value;
    CREATE VIEW bbb_shadow_leaf AS SELECT value FROM aaa_shadow_root;
    CREATE TEMP VIEW shadow_external_view AS SELECT value FROM shadow_view_leaf;
    CREATE TEMP VIEW shadow_second_external AS SELECT value FROM bbb_shadow_leaf;
    BEGIN
        CALL a_call_conf(ctx,result,payload,response);
        IF NOT coalesce(result.failed,false) OR result.msg::text NOT LIKE '%2BP01%bbb_shadow_leaf%' THEN
            RAISE EXCEPTION 'Expected an external dependent view to prevent the publication: %',result.msg;
        END IF;
        RAISE SQLSTATE 'P1001';
    EXCEPTION WHEN SQLSTATE 'P1001' THEN NULL;
              WHEN dependent_objects_still_exist THEN ASSERT position('bbb_shadow_leaf' IN SQLERRM) > 0, SQLERRM;
    END;
    ASSERT (SELECT value FROM pg_temp.shadow_external_view)=1;
    ASSERT (SELECT value FROM pg_temp.shadow_second_external)=2;
    DROP VIEW pg_temp.shadow_second_external;
    DROP VIEW pg_temp.shadow_external_view;
    result := NULL;
    result.failed := false;
    CREATE TABLE shadow_retiring_probe(stored demo_uom[]);
    COMMENT ON TABLE shadow_retiring_probe IS '$:t:md_catalog:1bf02::::::';
    CALL a_call_conf(ctx,result,payload,response);
    IF result.failed THEN RAISE EXCEPTION 'Publication failed: %',result.msg; END IF;
    ASSERT EXISTS (SELECT FROM pg_temp.tmp_conf_restructure_plan WHERE final_name='demo_uom' AND action='SHADOW_REBUILD');
    ASSERT old_count=(SELECT count(*) FROM demo_uom);
    ASSERT to_regclass('shadow_retiring_probe') IS NULL;
    ASSERT to_regclass('shadow_view_base') IS NULL AND to_regclass('shadow_materialized') IS NULL AND to_regclass('shadow_view_leaf') IS NULL;
    ASSERT to_regclass('aaa_shadow_root') IS NULL AND to_regclass('bbb_shadow_leaf') IS NULL;
    ASSERT old_presentation<>'presentation(demo_uom)'::regprocedure::oid;
    ASSERT (SELECT bool_and(presentation(u) IS NOT DISTINCT FROM u.description$) FROM demo_uom u WHERE u.description$<>'');
END $test$;
ROLLBACK;

-- Run each Save to PG in its own transaction, as the DBA endpoint does.
-- Both publications below commit in this disposable database and restore the flat model.
BEGIN;
SET LOCAL search_path=demo_typeser,app,pg_temp;
CREATE TEMP TABLE shadow_hierarchy_before AS
    SELECT array_agg(ref$::uuid ORDER BY ref$) AS refs, NULL::oid AS presentation_oid
    FROM demo_sku_property;
CREATE PROCEDURE pg_temp.publish_hierarchy_probe(source jsonb)
LANGUAGE plpgsql AS $publish$
DECLARE
    ctx a_ctx;
    result a_result;
    response jsonb;
BEGIN
    SELECT id INTO STRICT ctx.current_user_ref FROM a_auth_user WHERE email='1@localhost' AND dba;
    ctx.real_user_ref:=ctx.current_user_ref; ctx.site:=a_runtime_site_ref(0::smallint);
    ctx.request_mode:='dba'; ctx.proc:='conf-save'; result.failed:=false;
    CALL a_set_user_context(ctx);
    CALL a_call_conf(ctx,result,source,response);
    IF result.failed THEN RAISE EXCEPTION 'Hierarchy publication: %', result.msg; END IF;
END $publish$;
DO $enable$
DECLARE
    flat jsonb := (SELECT source FROM pg_temp.shadow_publication);
    property_index integer;
    property_type text;
    folder_fields jsonb;
BEGIN
    SELECT ord::int-1, substr(value->>'id',2) INTO STRICT property_index, property_type
    FROM jsonb_array_elements(flat->'types') WITH ORDINALITY t(value,ord)
    WHERE value->>'new_name'='demo_sku_property';
    SELECT jsonb_agg(CASE WHEN f->>'new_name'='parent$'
                          THEN jsonb_set(f,'{new_type}',to_jsonb(property_type)) ELSE f END ORDER BY position)
    INTO folder_fields
    FROM jsonb_array_elements(flat->'types') t,
         jsonb_array_elements(t->'attributes') WITH ORDINALITY fields(f,position)
    WHERE t->>'new_name'='demo_sku' AND f->>'new_name' IN ('parent$','is_group$');
    ASSERT jsonb_array_length(folder_fields)=2;
    CALL pg_temp.publish_hierarchy_probe(jsonb_set(flat,ARRAY['types',property_index::text,'attributes'],
        (flat->'types'->property_index->'attributes') || folder_fields));
    ASSERT (SELECT count(*)=2 FROM pg_attribute WHERE attrelid='demo_sku_property'::regclass
            AND attname IN ('parent$','is_group$') AND NOT attisdropped);
    UPDATE pg_temp.shadow_hierarchy_before SET presentation_oid='presentation(demo_sku_property)'::regprocedure::oid;
END $enable$;
COMMIT;
BEGIN;
SET LOCAL search_path=demo_typeser,app,pg_temp;
DO $disable$
DECLARE
    flat jsonb := (SELECT source FROM pg_temp.shadow_publication);
BEGIN
    CALL pg_temp.publish_hierarchy_probe(flat);
    ASSERT NOT EXISTS (SELECT FROM pg_attribute WHERE attrelid='demo_sku_property'::regclass
                       AND attname IN ('parent$','is_group$') AND NOT attisdropped);
    ASSERT (SELECT refs FROM pg_temp.shadow_hierarchy_before)
        IS NOT DISTINCT FROM (SELECT array_agg(ref$::uuid ORDER BY ref$) FROM demo_sku_property);
    ASSERT (SELECT presentation_oid FROM pg_temp.shadow_hierarchy_before)<>'presentation(demo_sku_property)'::regprocedure::oid;
END $disable$;
COMMIT;
