-- Install the hierarchy fixture in a disposable Tasks application. All writes in this test roll back.
BEGIN;
SET LOCAL search_path = demo_typeser, pg_temp;
SET LOCAL client_min_messages = warning;

\ir hierarchy-fixture.sql

DO $hierarchy$
DECLARE
    folder jsonb; child jsonb; grandchild jsonb; leaf jsonb; peer jsonb; typed_rows jsonb := '[{}]';
    actor a_ctx := pg_temp.hch_actor(); result a_result; answer jsonb; mode text; actual text[]; wanted text[];
    f record; invalid text; grouping record; headers text[]; null_key jsonb; empty_key jsonb;
    applicable jsonb; inapplicable jsonb; choice record; original_sites uuid[]; candidate_version bigint;
    positional jsonb; item_text_position integer; folder_filter jsonb; request jsonb; rows jsonb;
BEGIN
    folder := pg_temp.hch_save(jsonb_build_object('-2','HCH-test root','-7',true,'62','folder','63','shared','65',typed_rows,'66',typed_rows));
    child := pg_temp.hch_save(jsonb_build_object('-2','HCH-test nested','-7',true,'-6',folder->'-1'));
    grandchild := pg_temp.hch_save(jsonb_build_object('-2','HCH-test deep','-7',true,'-6',child->'-1'));
    leaf := pg_temp.hch_save(jsonb_build_object('-2','HCH-test leaf','-6',child->'-1','61','item','63','shared','64',typed_rows,'66',typed_rows));
    peer := pg_temp.hch_save('{"-2":"HCH-test other","-7":true}');
    ASSERT leaf->'77' IS NOT DISTINCT FROM '[]'::jsonb AND folder->'77' IS NOT DISTINCT FROM 'null'::jsonb,
        'Object reference lists must distinguish an applicable empty list from SQL NULL';
    SELECT jsonb_build_array('396c') || jsonb_agg(CASE field_id
               WHEN '-7' THEN 'true'::jsonb WHEN '-2' THEN to_jsonb('HNU positional folder'::text)
               WHEN '-16' THEN '0'::jsonb ELSE 'null'::jsonb END ORDER BY pos),
           max(pos) FILTER (WHERE field_name='item_text$')
        INTO positional,item_text_position FROM (
            SELECT field_id,field_name,row_number() OVER (ORDER BY field_id DESC)::integer AS pos
            FROM a_type_field_map WHERE owner_name='hch_catalog' AND field_name NOT IN ('ref$','predefined_name$')
        ) fields;
    result.failed := false;
    CALL a_call_conf_save_obj(actor,result,positional,answer);
    ASSERT NOT result.failed AND EXISTS (SELECT FROM hch_catalog WHERE description$='HNU positional folder'
        AND is_group$ AND item_text$ IS NULL AND item_rows$ IS NULL),result.msg::text;
    CALL a_call_conf_save_obj(actor,result,jsonb_set(positional,ARRAY[item_text_position::text],to_jsonb(''::text)),answer);
    ASSERT result.failed AND result.msg::text LIKE '%item_text$ is unavailable%',result.msg::text;

    -- The same interactive folder-only condition preserves the root folders in a tree and restricts a flat list.
    folder_filter := jsonb_build_object('1','00000000-0000-0000-0000-00000013'||a_www_type_suffix_from_code(-1186),
        '4',true,'8','{"1":[62]}'::jsonb,'9','{"1":[3,"folder"]}'::jsonb);
    request := jsonb_build_object('1','00000000-0000-0000-0000-0000396cffec','2','[[-2]]'::jsonb,
        '3',jsonb_build_object('5',jsonb_build_array(jsonb_build_object('1',folder_filter))),'4','{}'::jsonb,'5','{}'::jsonb,
        '6','{"1":"00000000-0000-0000-0000-00000001fa6a","4":1000}'::jsonb);
    result := NULL; result.failed := false;
    CALL a_call_www_view_query(actor,result,request || '{"7":{"1":1,"2":[],"3":null}}',answer);
    rows := answer#>'{4,3}';
    ASSERT NOT result.failed AND EXISTS (SELECT FROM jsonb_array_elements(rows) r WHERE r->1=folder->'-1')
        AND EXISTS (SELECT FROM jsonb_array_elements(rows) r WHERE r->1=peer->'-1'),coalesce(result.msg::text,answer::text);
    CALL a_call_www_view_query(actor,result,request,answer);
    ASSERT NOT result.failed AND jsonb_array_length(answer->'1')=1 AND answer#>'{1,0,1}'=folder->'-1',answer::text;
    CALL a_call_www_view_query(actor,result,jsonb_set(request - '3','{2}','[[77]]') || '{"3":{}}',answer);
    ASSERT NOT result.failed AND EXISTS(SELECT FROM jsonb_array_elements(answer->'1') r WHERE r->1=leaf->'-1' AND r->2='[]'::jsonb)
        AND EXISTS(SELECT FROM jsonb_array_elements(answer->'1') r WHERE r->1=folder->'-1' AND r->2='null'::jsonb),answer::text;
    CREATE TEMP TABLE hnu_candidate ON COMMIT DROP AS TABLE hch_catalog WITH NO DATA;
    FOR f IN SELECT fm.*,a.attnotnull FROM a_type_field_map fm JOIN pg_attribute a
        ON a.attrelid=fm.class_oid AND a.attnum=fm.attnum WHERE fm.owner_name='hch_catalog' AND fm.use_for IN ('for_folder','for_item') LOOP
        applicable := CASE WHEN f.use_for='for_item' THEN leaf ELSE folder END;
        inapplicable := CASE WHEN f.use_for='for_item' THEN folder ELSE leaf END;
        ASSERT NOT f.attnotnull AND inapplicable->f.field_id IS NOT DISTINCT FROM 'null'::jsonb,f.field_name;
        IF f.field_typ='t' OR f.field_type_t_typ NOT IN ('u','s') THEN
            TRUNCATE hnu_candidate;
            INSERT INTO hnu_candidate SELECT * FROM hch_catalog WHERE ref$=(applicable->>'-1')::uuid;
            EXECUTE format('UPDATE hnu_candidate SET %I=NULL',f.field_name);
            invalid:=a_object_hierarchy_error('1396c','hch_catalog',(applicable->>'-1')::uuid,'hnu_candidate',NULL);
            ASSERT invalid=format('Field %s requires a value for this kind of object',f.field_name),coalesce(invalid,f.field_name);
        END IF;
        PERFORM pg_temp.hch_save(inapplicable || jsonb_build_object(f.field_id,'invalid'),f.field_name || ' is unavailable');
    END LOOP;
    PERFORM pg_temp.hch_save('{"-2":"HNU scalar groups","69":2,"70":true,"71":"2026-11-29T00:00:00.000Z","73":[2,2]}');
    FOR grouping IN SELECT * FROM (VALUES (69,'0','2'),(70,'No','Yes'),(71,NULL,NULL),(73,'','2')) g(id,empty_value,filled_value) LOOP
        result.failed:=false;
        request := jsonb_build_object('1','00000000-0000-0000-0000-0000396cffec',
            '2','[[-2]]'::jsonb,'3','{}'::jsonb,'4','{}'::jsonb,'5','{}'::jsonb,
            '6','{"1":"00000000-0000-0000-0000-00000001fa6a","4":1000}'::jsonb,
            '7',jsonb_build_object('1',2,'2',jsonb_build_array(jsonb_build_array(grouping.id)),'3','[]'::jsonb));
        CALL a_call_www_view_query(actor,result,request,answer);
        IF result.failed THEN RAISE EXCEPTION 'Grouping %: %',grouping.id,result.msg; END IF;
        SELECT array_agg(g->>4),jsonb_agg(g) FILTER(WHERE g#>'{1,0,2}'='null'::jsonb AND g->>4='')
            INTO headers,null_key FROM jsonb_array_elements(answer#>'{4,3}') g;
        IF grouping.id=73 THEN
            SELECT g->1 INTO STRICT empty_key FROM jsonb_array_elements(answer#>'{4,3}') g WHERE g#>>'{1,0,2,0}'='0';
        END IF;
        ASSERT cardinality(headers)=3 AND jsonb_array_length(null_key)=1,format('%s: %s',grouping.id,headers);
        IF grouping.id=71 THEN
            ASSERT EXISTS (SELECT FROM unnest(headers) h WHERE h LIKE '%1%') AND EXISTS (SELECT FROM unnest(headers) h WHERE h LIKE '%2026%')
                AND NOT EXISTS(SELECT FROM unnest(headers) h WHERE h LIKE '0001-%'),format('%s',headers);
        ELSE ASSERT grouping.empty_value=ANY(headers) AND grouping.filled_value=ANY(headers),format('%s',headers); END IF;
        CALL a_call_www_view_query(actor,result,jsonb_set(request,'{7,3}',null_key#>'{0,1}'),answer);
        rows := answer#>'{4,3}';
        ASSERT NOT result.failed AND jsonb_array_length(rows)=(SELECT count(*) FROM hch_catalog WHERE is_group$)
            AND NOT EXISTS (SELECT FROM jsonb_array_elements(rows) r JOIN hch_catalog t ON t.ref$=(r->>1)::uuid WHERE NOT t.is_group$),
            format('Wrong members of NULL group %s: %s',grouping.id,rows);
        IF grouping.id=73 THEN
            CALL a_call_www_view_query(actor,result,jsonb_set(request,'{7,3}',empty_key),answer);
            rows := answer#>'{4,3}';
            ASSERT NOT result.failed AND jsonb_array_length(rows)=1 AND rows#>'{0,1}'=leaf->'-1',
                'Expanding an empty union must retrieve the item with rank zero';
        END IF;
    END LOOP;
    FOR choice IN SELECT ref$,description$ FROM demo_sku_kind WHERE predefined_name$ IN ('ingredient$','product$') LOOP
        PERFORM pg_temp.hch_save(jsonb_build_object('-2','RV5 ref '||choice.description$,'73',jsonb_build_array(0,choice.ref$)));
    END LOOP;
    PERFORM pg_temp.hch_save('{"-2":"RV5 text A","73":[3,"apple"]}');
    PERFORM pg_temp.hch_save('{"-2":"RV5 text Z","73":[3,"Zebra"]}');
    CALL a_call_www_view_query(actor,result,request,answer);
    SELECT array_agg(g->>4 ORDER BY i) INTO headers FROM jsonb_array_elements(answer#>'{4,3}') WITH ORDINALITY groups(g,i)
        WHERE g#>>'{1,0,2,0}' IN ('4','5');
    ASSERT NOT result.failed AND headers IS NOT DISTINCT FROM ARRAY['apple','Zebra','Finished product','Ingredient'],coalesce(result.msg::text,headers::text);
    DELETE FROM hch_catalog WHERE description$ LIKE 'RV5 ref %';
    SELECT sites INTO STRICT original_sites FROM a_type_map WHERE type_name='demo_sku_kind' AND t_typ='t';
    UPDATE a_type_map SET sites=array_remove(sites,actor.site) WHERE type_name='demo_sku_kind' AND t_typ='t';
    CALL a_call_www_view_query(actor,result,request,answer);
    ASSERT NOT result.failed AND EXISTS(SELECT FROM jsonb_array_elements(answer#>'{4,3}') g WHERE g->>4='apple'),
        coalesce(result.msg::text,answer::text);
    UPDATE a_type_map SET sites=original_sites WHERE type_name='demo_sku_kind' AND t_typ='t';
    PERFORM pg_temp.hch_save(jsonb_build_object('-1',leaf->'-1','-16',leaf->'-16','-7',true), 'existing item');
    PERFORM pg_temp.hch_save(jsonb_build_object('-1',folder->'-1','-16',folder->'-16','-7',false), 'existing item');
    PERFORM pg_temp.hch_save(peer || jsonb_build_object('-6',leaf->'-1'), 'existing folder');
    PERFORM pg_temp.hch_save(folder || jsonb_build_object('-6',folder->'-1'), 'own parent');
    PERFORM pg_temp.hch_save(folder || jsonb_build_object('-6',grandchild->'-1'), 'descendant');
    PERFORM pg_temp.hch_save(child || jsonb_build_object('-6',a_uuid_v7('396c')), 'existing folder');
    PERFORM pg_temp.hch_save(folder || '{"61":"wrong"}','item_text$');
    PERFORM pg_temp.hch_save(leaf || '{"62":"wrong"}','folder_text$');
    PERFORM pg_temp.hch_save(folder || '{"64":[{}]}','item_rows$');
    PERFORM pg_temp.hch_save(leaf || '{"65":[{}]}','folder_rows$');
    IF (SELECT cardinality(common_rows$) FROM hch_catalog WHERE ref$=(folder->>'-1')::uuid) <> 1 OR
       (SELECT item_text$ FROM hch_catalog WHERE ref$=(leaf->>'-1')::uuid) <> 'item' THEN RAISE EXCEPTION 'Valid data lost'; END IF;

    FOREACH mode IN ARRAY ARRAY['items','folders','folders_and_items','subtree'] LOOP
        result := NULL; result.failed := false;
        CALL a_call_www_choice(actor,result,jsonb_build_object('type','396c','text','HCH-test','folders_and_items',
            CASE WHEN mode='subtree' THEN 'folders_and_items' ELSE mode END) ||
            CASE WHEN mode='subtree' THEN jsonb_build_object('exclude_subtree',folder->'-1') ELSE '{}'::jsonb END,answer);
        IF result.failed THEN RAISE EXCEPTION 'Choice failed: %',result.msg; END IF;
        SELECT array_agg(value->>'-2' ORDER BY value->>'-2') INTO actual FROM jsonb_array_elements(answer->'rows');
        wanted := CASE mode WHEN 'items' THEN ARRAY['HCH-test leaf'] WHEN 'folders' THEN ARRAY['HCH-test deep','HCH-test nested','HCH-test other','HCH-test root']
            WHEN 'subtree' THEN ARRAY['HCH-test other'] ELSE ARRAY['HCH-test deep','HCH-test leaf','HCH-test nested','HCH-test other','HCH-test root'] END;
        IF actual IS DISTINCT FROM wanted THEN RAISE EXCEPTION 'Choice %: expected %, got %',mode,wanted,actual; END IF;
    END LOOP;
    -- The deep folder stays visible under RLS even when its direct parent does not.
    CREATE POLICY hch_hide_intermediate ON hch_catalog AS RESTRICTIVE FOR SELECT TO r1_runtime
        USING (description$ <> 'HCH-test nested');
    CALL a_call_www_choice(actor,result,jsonb_build_object('type','396c','text','','anchor',grandchild->>'-1',
        'folders_and_items','folders'),answer);
    IF result.failed OR NOT EXISTS (SELECT FROM jsonb_array_elements(answer->'rows') r WHERE r->>'-1'=grandchild->>'-1') THEN RAISE EXCEPTION 'Expected visible deep folder: %',answer; END IF;
    CALL a_call_www_choice(actor,result,jsonb_build_object('type','396c','text','','anchor',grandchild->>'-1',
        'exclude_subtree',folder->>'-1','folders_and_items','folders'),answer);
    IF result.failed OR EXISTS (SELECT FROM jsonb_array_elements(answer->'rows') r WHERE r->>'-1'=grandchild->>'-1') THEN RAISE EXCEPTION 'RLS exposed an excluded descendant: %',answer; END IF;
    CALL a_call_www_choice(actor,result,jsonb_build_object('type','396c','text','','exclude_subtree',child->>'-1'),answer);
    ASSERT result.failed AND result.msg::text LIKE '%Excluded object is unavailable%',result.msg::text;
    result := NULL; result.failed := false;
    -- The ordinary reference chooser policy is a UI rule. The write API accepts either reference kind.
    PERFORM pg_temp.hch_save(leaf || jsonb_build_object('68',(SELECT ref$ FROM demo_warehouse WHERE predefined_name$='north$')));
    CALL a_call_json_save_obj(actor,result,'10d79',jsonb_build_object('-2','HCH plan group','-7',true,'-5','1ffd8'),answer);
    IF result.failed OR NOT EXISTS (SELECT FROM demo_sku_property WHERE ref$=(answer->>'-1')::uuid AND is_group$ AND type$ IS NULL)
        THEN RAISE EXCEPTION 'A characteristic group must keep an empty value type: % %',answer,result.msg; END IF;
    CALL a_call_json_save_obj(actor,result,'10d79',jsonb_build_object('-2','HCH plan item','-5','1ffd8'),answer);
    IF result.failed OR NOT EXISTS (SELECT FROM demo_sku_property WHERE ref$=(answer->>'-1')::uuid AND NOT is_group$ AND type$::text='1ffd8')
        THEN RAISE EXCEPTION 'A characteristic item must retain its value type: % %',answer,result.msg; END IF;

    ASSERT (SELECT use_for='for_item' FROM a_type_field_map WHERE owner_name='demo_sku_property' AND field_name='type$'),
        'The standard characteristic value type must have item scope';
    BEGIN
        CALL a_call_conf_publish_presentations('[{"id":"1396c","t_typ":"t","presentation_template":[{"field_id":"62","prefix":"","suffix":"","format":{"kind":"string"}}]}]');
        RAISE EXCEPTION 'Required folder-only presentation part was accepted';
    EXCEPTION WHEN raise_exception THEN
        ASSERT SQLERRM LIKE '%scoped presentation field must be optional%',SQLERRM;
    END;
    CALL a_call_conf_publish_presentations('[{"id":"1396c","t_typ":"t","presentation_template":[{"field_id":"62","prefix":"","suffix":"","optional":1,"format":{"kind":"string"}}]}]');
    ASSERT (SELECT bool_and(presentation(h) IS NOT DISTINCT FROM coalesce(h.folder_text$,'')) FROM hch_catalog h),
        'Optional folder-only fields must render for folders and disappear on items';

    -- Exercise the actual registered dispatcher and both hierarchy checks around BeforeWrite.
    CREATE OR REPLACE PROCEDURE event_demo_practice_write(IN ctx a_ctx, INOUT result a_result, IN write_ctx a_before_write_ctx)
    LANGUAGE plpgsql AS $hook$ BEGIN
        EXECUTE format('UPDATE %s SET item_text$=%L',write_ctx.candidate_data_rel,'from hook');
    END $hook$;
    UPDATE a_type_map SET before_write=ARRAY['event_demo_practice_write'] WHERE id='1396c';
    TRUNCATE hnu_candidate;
    INSERT INTO hnu_candidate SELECT * FROM hch_catalog WHERE ref$=(folder->>'-1')::uuid;
    result:=NULL; result.failed:=false;
    CALL a_call_save_obj_rel(actor,result,'1396c',false,(folder->>'-1')::uuid,(folder->>'-16')::bigint,'hnu_candidate');
    ASSERT result.failed AND result.msg::text LIKE '%item_text$ is unavailable%' AND
        (SELECT item_text$ IS NULL FROM hch_catalog WHERE ref$=(folder->>'-1')::uuid),result.msg::text;
    TRUNCATE hnu_candidate;
    INSERT INTO hnu_candidate SELECT * FROM hch_catalog WHERE ref$=(leaf->>'-1')::uuid;
    result:=NULL; result.failed:=false;
    SELECT version$ INTO STRICT candidate_version FROM hnu_candidate;
    CALL a_call_save_obj_rel(actor,result,'1396c',false,(leaf->>'-1')::uuid,candidate_version,'hnu_candidate');
    ASSERT NOT result.failed AND (SELECT item_text$='from hook' FROM hch_catalog WHERE ref$=(leaf->>'-1')::uuid),result.msg::text;
END $hierarchy$;

DO $captions$
DECLARE number_expr text; date_expr text; number_caption text; date_caption text;
BEGIN
    SELECT a_list_group_caption(field_type_id,'42') INTO STRICT number_expr
        FROM a_type_field_map WHERE owner_name='hch_catalog' AND field_name='item_number$';
    SELECT a_list_group_caption(field_type_id,'timestamp ''2026-01-02 14:30''') INTO STRICT date_expr
        FROM a_type_field_map WHERE owner_name='hch_catalog' AND field_name='item_date$';
    SET LOCAL search_path=pg_catalog,pg_temp;
    EXECUTE format('SELECT %s, %s',number_expr,date_expr) INTO number_caption,date_caption;
    ASSERT number_caption='42' AND date_caption LIKE '%2026%',
        'Published captions must resolve their formatters independently of the caller search path';
END $captions$;
ROLLBACK;
\echo PASS hierarchy object and positional writes, scoped fields and sections, scalar groups, folder filters, choosers and excluded subtree
