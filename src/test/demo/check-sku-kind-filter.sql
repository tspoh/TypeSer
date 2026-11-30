-- Run against the published Tasks template with its predefined Pantry and Supplies folders.
BEGIN READ ONLY;
SET LOCAL search_path = demo_typeser, pg_temp;

DO $check$
DECLARE
    ctx a_ctx;
    result a_result;
    base jsonb := '{"1":"00000000-0000-0000-0000-00000d7bffec","2":[[-2]],"3":{},"4":{},"5":{}}';
    first_page jsonb := '{"6":{"1":"00000000-0000-0000-0000-00000001fa6a","4":1000}}';
    branch jsonb := '{"1":1,"2":[],"3":null}';
    kind uuid; pantry uuid; supplies uuid; oats uuid; tea uuid; scope uuid;
    predicate jsonb; options jsonb; answer jsonb; rows jsonb;
    expected uuid[]; actual uuid[];
BEGIN
    SELECT id INTO STRICT ctx.current_user_ref FROM a_auth_user WHERE dba AND email='1@localhost';
    ctx.real_user_ref := ctx.current_user_ref;
    ctx.site := a_runtime_site_ref(2::smallint);
    CALL a_set_user_context(ctx);
    result.failed := false;
    SELECT ref$ INTO STRICT kind FROM demo_sku_kind WHERE predefined_name$='ingredient$';
    SELECT ref$ INTO STRICT pantry FROM demo_sku WHERE predefined_name$='pantry$';
    SELECT ref$ INTO STRICT supplies FROM demo_sku WHERE predefined_name$='supplies$';
    SELECT ref$ INTO STRICT oats FROM demo_sku WHERE predefined_name$='oats$';
    SELECT ref$ INTO STRICT tea FROM demo_sku WHERE predefined_name$='tea$';
    predicate := jsonb_build_object('1','00000000-0000-0000-0000-00000013'||a_www_type_suffix_from_code(-1186),
        '4',true,'8','{"1":[1]}'::jsonb,'9',jsonb_build_object('1',jsonb_build_array(0,kind)));
    -- Both the Item kind selector and the ordinary Configure list condition have the same folder semantics.
    FOREACH options IN ARRAY ARRAY[jsonb_build_object('11',kind),
        jsonb_build_object('3',jsonb_build_object('5',jsonb_build_array(jsonb_build_object('1',predicate))))] LOOP
        FOREACH scope IN ARRAY ARRAY[NULL::uuid,pantry,supplies] LOOP
            CALL a_call_www_view_query(ctx,result,base || options || first_page ||
                jsonb_build_object('7',branch || jsonb_build_object('3',scope)),answer);
            IF result.failed THEN RAISE EXCEPTION '%',result.msg; END IF;
            rows := answer #> '{4,3}';
            actual := ARRAY(SELECT (r->>1)::uuid FROM jsonb_array_elements(rows) r ORDER BY 1);
            expected := ARRAY(SELECT ref$ FROM demo_sku WHERE
                (parent$=scope OR scope IS NULL AND (parent$ IS NULL OR parent$='00000000-0000-0000-0000-000000000d7b'))
                AND (is_group$ OR kind$=kind) ORDER BY ref$);
            IF actual IS DISTINCT FROM expected OR EXISTS (
                SELECT FROM jsonb_array_elements(rows) r WHERE (r->>2)::boolean IS DISTINCT FROM
                    EXISTS(SELECT FROM demo_sku WHERE parent$=(r->>1)::uuid AND (is_group$ OR kind$=kind))
            ) THEN RAISE EXCEPTION 'Unexpected SKU branch or child state for %: expected %, got %',scope,expected,rows; END IF;
        END LOOP;
        CALL a_call_www_view_query(ctx,result,base || options ||
            jsonb_build_object('7',branch || jsonb_build_object('4',oats)),answer);
        IF result.failed OR answer->'5' IS DISTINCT FROM jsonb_build_array(pantry,oats) THEN
            RAISE EXCEPTION 'Missing selected item or its folder: % %', result.msg,answer; END IF;
        CALL a_call_www_view_query(ctx,result,base || options ||
            jsonb_build_object('7',branch || jsonb_build_object('4',tea)),answer);
        IF result.failed OR answer->'5' IS DISTINCT FROM 'null'::jsonb THEN
            RAISE EXCEPTION 'A different kind was reachable: % %',result.msg,answer; END IF;
        CALL a_call_www_view_query(ctx,result,base || options || first_page,answer);
        rows := answer->'1';
        IF result.failed OR NOT EXISTS (SELECT FROM jsonb_array_elements(rows) r WHERE (r->>1)::uuid=oats)
            OR EXISTS (SELECT FROM jsonb_array_elements(rows) r JOIN demo_sku s ON s.ref$=(r->>1)::uuid
                       WHERE s.is_group$ OR s.kind$ IS DISTINCT FROM kind)
        THEN RAISE EXCEPTION 'Unexpected flat list for the selected kind: %',result.msg; END IF;
        CALL a_call_www_view_query(ctx,result,base || options || first_page ||
            jsonb_build_object('7',branch,'13',jsonb_build_object('exclude_subtree',pantry)),answer);
        IF result.failed OR EXISTS (SELECT FROM jsonb_array_elements(answer #> '{4,3}') r WHERE (r->>1)::uuid=pantry)
            OR NOT EXISTS (SELECT FROM jsonb_array_elements(answer #> '{4,3}') r WHERE (r->>1)::uuid=supplies)
        THEN RAISE EXCEPTION 'Chooser subtree restriction or unrelated folder lost: %',result.msg; END IF;
    END LOOP;
    -- A folder-only picker must apply an interactive condition even when every candidate is a folder.
    options := base || first_page || jsonb_build_object('7',branch,'13','{"folders_and_items":"folders"}'::jsonb);
    CALL a_call_www_view_query(ctx,result,options || jsonb_build_object('3',
        jsonb_build_object('5',jsonb_build_array(jsonb_build_object('1',predicate)))),answer);
    IF result.failed OR answer #> '{4,3}' IS DISTINCT FROM '[]'::jsonb THEN
        RAISE EXCEPTION 'A folders-only picker ignored the item kind condition: % %',result.msg,answer; END IF;
    predicate := predicate || jsonb_build_object('8','{"1":[-1]}'::jsonb,'9',jsonb_build_object('1',jsonb_build_array(0,pantry)));
    CALL a_call_www_view_query(ctx,result,options || jsonb_build_object('3',
        jsonb_build_object('5',jsonb_build_array(jsonb_build_object('1',predicate)))),answer);
    actual := ARRAY(SELECT (r->>1)::uuid FROM jsonb_array_elements(answer #> '{4,3}') r);
    IF result.failed OR actual IS DISTINCT FROM ARRAY[pantry] THEN
        RAISE EXCEPTION 'Expected only the matching Pantry folder: % %',result.msg,answer; END IF;
END $check$;
ROLLBACK;
