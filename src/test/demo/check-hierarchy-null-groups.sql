-- Exercise a real empty reference and SQL NULL together without changing demo data.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL search_path=demo_typeser,pg_temp;
CREATE INDEX rv5_null_kind ON demo_sku(kind$) WHERE kind$ IS NULL;
DO $groups$
DECLARE
    ctx a_ctx; res a_result; reply jsonb; roots jsonb; branch jsonb; detail jsonb;
    sample demo_sku; blank demo_sku_kind$_ref := '00000000-0000-0000-0000-000000000d78';
    request jsonb := '{"1":"00000000-0000-0000-0000-00000d7bffec","2":[[-2],[1]],"3":{},"4":{},"5":{},
        "6":{"1":"00000000-0000-0000-0000-00000001fa6a","4":1000},"7":{"1":2,"2":[[1]],"3":[]}}';
    kind_key jsonb; captions text[]; expected text[]; condition record; predicate jsonb; flat_rows jsonb;
    native_value jsonb; null_test text; query_plan json;
BEGIN
    SELECT id INTO STRICT ctx.current_user_ref FROM a_auth_user WHERE dba AND email='1@localhost';
    ctx.real_user_ref := ctx.current_user_ref; ctx.site:=a_runtime_site_ref(2::smallint);
    CALL a_set_user_context(ctx);
    IF EXISTS (SELECT FROM demo_sku WHERE is_group$ AND (kind$ IS NOT NULL OR uom$ IS NOT NULL)
        OR NOT is_group$ AND (kind$ IS NULL OR uom$ IS NULL))
        OR EXISTS (SELECT FROM pg_attribute WHERE attrelid='demo_sku'::regclass AND attname IN ('kind$','uom$') AND attnotnull)
        OR NOT EXISTS (SELECT FROM demo_sku WHERE is_group$ AND parent$='00000000-0000-0000-0000-000000000d7b')
        THEN RAISE EXCEPTION 'Incorrect storage of item-only columns or root parent'; END IF;
    SELECT * INTO STRICT sample FROM demo_sku WHERE predefined_name$='oats$';
    UPDATE demo_sku SET kind$=blank WHERE ref$=sample.ref$;
    native_value:=a_list_value(jsonb_build_object('expr','kind$','role','a','type',
        (SELECT field_type_id FROM a_type_field_map WHERE owner_name='demo_sku' AND field_name='kind$')));
    null_test:=a_list_compare(native_value,'{"null_literal":true}','=');
    ASSERT a_list_compare(native_value,'{"null_literal":true}','<>') LIKE '%IS NOT NULL%', 'Native non-null test';
    SET LOCAL enable_seqscan=off;
    EXECUTE format('EXPLAIN (FORMAT JSON) SELECT kind$ FROM demo_sku WHERE %s',null_test) INTO query_plan;
    ASSERT query_plan::text LIKE '%rv5_null_kind%' OR query_plan::text LIKE '%Index Cond%IS NULL%',query_plan::text;
    RESET enable_seqscan;
    res.failed := false;
    CALL a_call_www_view_query(ctx,res,request,reply);
    IF res.failed THEN RAISE EXCEPTION '%',res.msg; END IF;
    roots:=reply#>'{4,3}';
    IF (SELECT count(*) FROM jsonb_array_elements(roots) g WHERE g->>4='') <> 2 THEN
        RAISE EXCEPTION 'Expected separate blank captions for folders and unfilled items: %',roots; END IF;
    IF roots#>'{0,1,0,2}' IS DISTINCT FROM 'null'::jsonb OR roots#>'{1,1,0,2}' IS DISTINCT FROM to_jsonb(blank)
        THEN RAISE EXCEPTION 'The NULL group must precede the typed empty reference'; END IF;
    SELECT array_agg(g->>4 ORDER BY i),array_agg(g->>4 ORDER BY upper(g->>4) COLLATE a_list_text)
        INTO captions,expected FROM jsonb_array_elements(roots) WITH ORDINALITY groups(g,i);
    IF captions IS DISTINCT FROM expected THEN RAISE EXCEPTION 'Reference groups are out of caption order: %',captions; END IF;
    FOR branch IN SELECT g FROM jsonb_array_elements(roots) g WHERE g->>4='' LOOP
        kind_key:=branch#>'{1,0,2}';
        CALL a_call_www_view_query(ctx,res,jsonb_set(request,'{7,3}',branch->1),reply);
        IF res.failed OR jsonb_array_length(reply#>'{4,3}')=0 THEN RAISE EXCEPTION 'Empty branch: % %',kind_key,res.msg; END IF;
        FOR detail IN SELECT g FROM jsonb_array_elements(reply#>'{4,3}') g LOOP
            IF kind_key='null'::jsonb THEN
                IF detail#>'{3,1}' IS DISTINCT FROM 'null'::jsonb OR NOT EXISTS (
                    SELECT FROM demo_sku WHERE ref$=(detail->>1)::uuid AND is_group$) THEN RAISE EXCEPTION 'Invalid NULL branch %',detail; END IF;
            ELSIF kind_key<>to_jsonb(blank) OR detail#>'{3,1}' IS DISTINCT FROM to_jsonb(blank)
                OR NOT EXISTS (SELECT FROM demo_sku WHERE ref$=(detail->>1)::uuid AND NOT is_group$ AND kind$=blank)
                THEN RAISE EXCEPTION 'Invalid empty reference branch %',detail; END IF;
        END LOOP;
    END LOOP;
    FOR condition IN SELECT * FROM (VALUES
        (16,jsonb_build_object('1',jsonb_build_array(0,blank)),'filled'),
        (11,jsonb_build_object('3',jsonb_build_array(jsonb_build_array(0,blank))),'filled'),
        (6,'{}'::jsonb,'filled'),
        (4,jsonb_build_object('3',jsonb_build_array(NULL,jsonb_build_array(0,blank))),'both'),
        (11,jsonb_build_object('3',jsonb_build_array(NULL,jsonb_build_array(0,blank))),'filled'),
        (13,'{}'::jsonb,'both'),(19,'{"1":null}'::jsonb,'folders'),
        (16,'{"1":null}'::jsonb,'items'),(19,jsonb_build_object('1',jsonb_build_array(0,blank)),'blank')
    ) tests(comparison,rhs,expected) LOOP
        predicate:=jsonb_build_object('1','00000000-0000-0000-0000-0000'||lpad(to_hex(condition.comparison),4,'0')||a_www_type_suffix_from_code(-1186),
            '4',true,'8','{"1":[1]}'::jsonb,'9',condition.rhs);
        CALL a_call_www_view_query(ctx,res,(request-'7')||jsonb_build_object('3',
            jsonb_build_object('5',jsonb_build_array(jsonb_build_object('1',predicate)))),reply);
        flat_rows:=reply->'1';
        IF res.failed OR coalesce(jsonb_array_length(flat_rows),0)=0 OR EXISTS (
            SELECT FROM jsonb_array_elements(flat_rows) r JOIN demo_sku s ON s.ref$=(r->>1)::uuid
            WHERE NOT CASE condition.expected WHEN 'filled' THEN s.kind$ IS NOT NULL AND s.kind$<>blank
                WHEN 'items' THEN NOT s.is_group$ WHEN 'folders' THEN s.is_group$
                WHEN 'blank' THEN s.kind$ IS NOT DISTINCT FROM blank ELSE s.kind$ IS NULL OR s.kind$=blank END)
        THEN RAISE EXCEPTION 'Unexpected flat filter %, %: %',condition.comparison,condition.expected,res.msg; END IF;
        IF condition.expected IN ('both','folders','blank') AND jsonb_array_length(flat_rows)<>(SELECT count(*) FROM demo_sku
            WHERE CASE condition.expected WHEN 'both' THEN kind$ IS NULL OR kind$=blank WHEN 'folders' THEN is_group$ ELSE kind$=blank END)
        THEN RAISE EXCEPTION 'Incomplete flat filter %',condition.expected; END IF;
    END LOOP;
END $groups$;
ROLLBACK;
\echo PASS hierarchy storage, blank reference and NULL group identities, order, expansion and wire values
