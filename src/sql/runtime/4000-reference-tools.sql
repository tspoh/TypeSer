-- The client sends a location discovered by Find. Resolve it again under the
-- caller's row policies before touching storage; JSON is never executable SQL.
CREATE OR REPLACE FUNCTION a_visible_reference_type(ctx a_ctx, target uuid) RETURNS text
LANGUAGE plpgsql STABLE AS $$
DECLARE
    rel record;
BEGIN
    SELECT t.id,t.type_name AS table_name INTO rel FROM a_type_map t WHERE t.id = a_www_persistent_type_id(target)
        AND t.t_typ = 't' AND ctx.site = ANY(t.sites) AND t.type_name NOT IN ('a_event_log','md_dynamic_view')
        AND t.typ IN ('md_catalog','md_document','md_characteristic_type_plan','md_chart_of_accounts','md_exchange_plan','md_settings','md_enum');
    IF NOT FOUND OR NOT a_characteristic_reference_visible(rel.id,rel.table_name,'ref$',target) THEN
        RAISE EXCEPTION 'The object is unavailable on this site';
    END IF;
    RETURN rel.id;
END;
$$;

CREATE OR REPLACE PROCEDURE a_call_reference_edit(IN ctx a_ctx, INOUT result a_result, IN request jsonb, INOUT output jsonb)
LANGUAGE plpgsql AS $$
DECLARE
    target uuid := (request->>'target')::uuid;
    replacement uuid := (request->>'replacement')::uuid;
    hit a_reference_hit;
    rel record;
    leaf record;
    location jsonb := request->'hit';
    original jsonb;
    updated jsonb;
    data jsonb;
    old_wire jsonb;
    new_wire jsonb;
    write_result record;
    register_key jsonb;
    match_key text;
    refusal text;
    path_type text;
    path_field a_type_field_map;
    clear_path text[];
    proposed_owner uuid;
    proposed_parent uuid;
    step integer;
BEGIN
    CALL a_exchange_barrier();
    PERFORM a_visible_reference_type(ctx,target);
    SELECT h.* INTO STRICT hit FROM a_find_references(ARRAY[target],ctx.site) h
    WHERE h.source_type_id = location->>'source_type_id'
      AND to_jsonb(h.storage_path) = location->'storage_path'
      AND h.source_ref IS NOT DISTINCT FROM (location->>'source_ref')::uuid
      AND h.source_key IS NOT DISTINCT FROM nullif(location->'source_key','null'::jsonb);
    IF hit.source_version IS DISTINCT FROM location->>'source_version' THEN
        RAISE EXCEPTION 'The source changed. Run Find references again.';
    END IF;
    SELECT * INTO STRICT rel FROM a_reference_tables() WHERE id = hit.source_type_id;
    IF hit.recorder_ref IS NOT NULL THEN RAISE EXCEPTION 'Edit this movement in its recorder and repost the document'; END IF;
    IF request->>'action' = 'replace' THEN
        IF NOT request ? 'replacement' OR jsonb_typeof(request->'replacement') NOT IN ('null','string') THEN
            RAISE EXCEPTION 'Choose a replacement reference or explicitly request clearing';
        END IF;
        refusal := a_runtime_write_refusal(ctx);
        IF refusal IS NOT NULL THEN RAISE EXCEPTION '%',refusal; END IF;
        SELECT * INTO STRICT leaf FROM a_type_map WHERE id = hit.leaf_type_id;
        IF replacement IS NOT NULL AND NOT (a_visible_reference_type(ctx,replacement) = ANY(leaf.reference_type_ids)) THEN
            RAISE EXCEPTION 'The new object type is incompatible with this field';
        END IF;
        IF replacement = target THEN RAISE EXCEPTION 'Choose a different replacement'; END IF;
    END IF;
    IF hit.source_ref IS NOT NULL THEN
        -- Reserve the same candidate dependencies as a regular save
        -- before locking the source row. Re-read the version below.
        IF EXISTS(SELECT FROM a_type_field_map WHERE owner_id=rel.id AND field_id IN ('-8','-6')) THEN
            EXECUTE format('SELECT to_jsonb(t) FROM %I.%I t WHERE t."ref$"=$1',current_schema(),rel.table_name)
                INTO STRICT original USING hit.source_ref;
            proposed_owner:=CASE WHEN hit.storage_path[1]='owner$' THEN replacement ELSE (original->>'owner$')::uuid END;
            IF proposed_owner > '00000000-0000-0000-0000-00000000ffff'::uuid THEN
                PERFORM a_tx_lock(a_tx_key(25,'master',to_jsonb(proposed_owner)),true);
            END IF;
            proposed_parent:=CASE WHEN hit.storage_path[1]='parent$' THEN replacement ELSE (original->>'parent$')::uuid END;
        END IF;
        CALL a_exchange_object(rel.id,hit.source_ref,false,false);
        IF original ? 'parent$' THEN
            PERFORM a_tx_locks(ARRAY[a_hierarchy_key(hit.source_ref)],a_hierarchy_keys(rel.table_name,proposed_parent));
        END IF;
        CALL a_lock_written_object(rel.id,hit.source_ref);
        EXECUTE format('SELECT to_jsonb(t) FROM %I.%I t WHERE t."ref$"=$1 FOR UPDATE',current_schema(),rel.table_name)
            INTO STRICT original USING hit.source_ref;
        IF original->>'version$' IS DISTINCT FROM hit.source_version THEN RAISE EXCEPTION 'The source version changed'; END IF;
    ELSE
        SELECT string_agg(format('t.%1$I = k.%1$I',f.field_name),' AND ' ORDER BY f.attnum) INTO STRICT match_key
        FROM a_type_field_map f WHERE f.owner_id = rel.id AND (f.field_typ = 'd' OR f.field_id = '-13');
        EXECUTE format('SELECT to_jsonb(t),%1$s FROM %2$I.%3$I t, jsonb_populate_record(NULL::%2$I.%3$I,$1) k WHERE %4$s',
            a_conf_full_json_expr(rel.id,'t',false),current_schema(),rel.table_name,match_key)
            INTO STRICT original,old_wire USING hit.source_key;
        IF md5(original::text) <> hit.source_version THEN RAISE EXCEPTION 'The register row changed'; END IF;
        register_key := a_info_register_editor_key(rel.id,old_wire);
        IF request->>'action' = 'register_key' THEN
            output := register_key;
            RETURN;
        END IF;
    END IF;
    IF original #>> hit.storage_path IS DISTINCT FROM target::text THEN RAISE EXCEPTION 'The selected field changed'; END IF;
    IF hit.clear_removes_value AND replacement IS NULL THEN
        IF request->'remove_value' IS DISTINCT FROM 'true'::jsonb THEN
            RAISE EXCEPTION 'Confirm removal of this characteristic value record';
        END IF;
        CALL a_call_json_info_register_editor(ctx,result,rel.id,'delete',register_key,to_jsonb(old_wire::text),NULL,output);
        output := 'true';
        RETURN;
    END IF;
    -- A typed reference has its own empty identity; a reference union uses SQL NULL.
    data := CASE WHEN replacement IS NOT NULL THEN to_jsonb(replacement)
        WHEN leaf.t_typ = 'f' THEN to_jsonb((repeat('0',28) || right(leaf.id,4))::uuid)
        ELSE 'null'::jsonb END;
    clear_path := hit.storage_path;
    IF replacement IS NULL THEN
        path_type := rel.id;
        FOR step IN 1..cardinality(hit.storage_path) LOOP
            IF hit.storage_path[step] ~ '^[0-9]+$' THEN CONTINUE; END IF;
            SELECT * INTO STRICT path_field FROM a_type_field_map WHERE
                owner_id=CASE WHEN EXISTS (SELECT FROM a_type_map WHERE id=path_type AND t_typ='s')
                    THEN '2'||right(path_type,4) ELSE path_type END AND field_name=hit.storage_path[step];
            IF (SELECT t_typ='s' OR typ='md_scalar_ref_union' FROM a_type_map WHERE id=path_type)
               AND (step=cardinality(hit.storage_path) OR step=cardinality(hit.storage_path)-1 AND hit.storage_path[step+1]='r') THEN
                clear_path := hit.storage_path[1:step-1];
                data := 'null'::jsonb;
                EXIT;
            END IF;
            path_type := path_field.field_type_id;
        END LOOP;
    END IF;
    updated := jsonb_set(original,clear_path,data,false);
    IF hit.source_ref IS NOT NULL THEN
        EXECUTE format('CALL a_call_save_obj($1,$2,jsonb_populate_record(NULL::%I.%I,$3))',current_schema(),rel.table_name)
            INTO write_result USING ctx,result,updated;
        result := write_result.result;
    ELSE
        EXECUTE format('SELECT %s FROM jsonb_populate_record(NULL::%I.%I,$1) t',
            a_conf_full_json_expr(rel.id,'t',false),current_schema(),rel.table_name) INTO STRICT new_wire USING updated;
        CALL a_call_json_info_register_editor(ctx,result,rel.id,'update',register_key,to_jsonb(old_wire::text),new_wire,output);
    END IF;
    output := 'true';
EXCEPTION WHEN no_data_found THEN RAISE EXCEPTION 'The reference changed or is unavailable. Run Find references again.';
END;
$$;

CREATE OR REPLACE PROCEDURE a_call_www_reference_tools(IN ctx a_ctx, INOUT result a_result, IN request jsonb, INOUT response jsonb)
LANGUAGE plpgsql AS $$
DECLARE
    action text := request->>'action';
    target uuid := (request->>'target')::uuid;
    selection uuid[];
    data jsonb;
BEGIN
    IF result.failed THEN RETURN; END IF;
    IF action = 'types' THEN
        SELECT coalesce(jsonb_agg(CASE WHEN request @> '{"include_ids":true}'::jsonb
            THEN jsonb_build_object('id',t.id,'name',t.type_name) ELSE to_jsonb(t.type_name) END ORDER BY t.type_name),'[]') INTO data
        FROM a_type_map t WHERE t.t_typ = 't' AND ctx.site = ANY(t.sites) AND t.type_name NOT IN ('md_dynamic_view','a_event_log')
            AND t.typ IN ('md_document','md_catalog','md_characteristic_type_plan','md_chart_of_accounts','md_exchange_plan','md_enum')
            AND (request->>'leaf_type_id' IS NULL OR EXISTS (SELECT FROM a_type_map leaf
                 WHERE leaf.id=request->>'leaf_type_id' AND t.id=ANY(leaf.reference_type_ids)));
    ELSIF action = 'settings' THEN
        SELECT t.table_name INTO action FROM a_reference_tables() t
        WHERE t.id = a_www_persistent_type_id(target) AND t.kind = 'md_settings' AND ctx.site = ANY(t.sites);
        IF FOUND THEN
            SELECT q.rows INTO data FROM a_execute_rls_list_query(format(
                'SELECT count(*)::integer,jsonb_agg(%s)->0 FROM %I.%I t WHERE t."ref$"=$1',
                a_conf_full_json_expr(a_www_persistent_type_id(target),'t',false),current_schema(),action),
                target,current_schema()) q;
        END IF;
    ELSIF action = 'find' THEN
        PERFORM a_visible_reference_type(ctx,target);
        SELECT coalesce(jsonb_agg(to_jsonb(h) ORDER BY h.source_type,h.source_presentation,h.field_path),'[]')
            INTO data FROM a_find_references(ARRAY[target],ctx.site) h;
    ELSIF action = 'register_key' THEN
        IF request #>> '{hit,source_ref}' IS NOT NULL THEN RAISE EXCEPTION 'Expected an independent register row'; END IF;
        CALL a_call_reference_edit(ctx,result,request,data);
    ELSE
        IF NOT coalesce(a_reference_admin(ctx),false) THEN RAISE EXCEPTION 'This operation requires a site administrator'; END IF;
        CASE action
          WHEN 'candidates' THEN data := a_marked_candidates(ctx,NULL);
          WHEN 'check','delete' THEN
            IF NOT request ? 'selected' OR jsonb_typeof(request->'selected') NOT IN ('null','array') THEN
                RAISE EXCEPTION 'Choose full deletion or supply an explicit selection';
            END IF;
            IF jsonb_typeof(request->'selected') = 'array' THEN
                selection := ARRAY(SELECT v::uuid FROM jsonb_array_elements_text(request->'selected') v);
            END IF;
            CALL a_call_delete_marked_objects(ctx,result,selection,action = 'check',data);
          WHEN 'replace' THEN CALL a_call_reference_edit(ctx,result,request,data);
          ELSE RAISE EXCEPTION 'Unknown reference tool operation';
        END CASE;
    END IF;
    response := jsonb_build_object('data',data);
END;
$$;
REVOKE ALL ON FUNCTION a_visible_reference_type(a_ctx,uuid) FROM PUBLIC,r1_runtime;
REVOKE ALL ON PROCEDURE a_call_reference_edit(a_ctx,a_result,jsonb,jsonb),
    a_call_www_reference_tools(a_ctx,a_result,jsonb,jsonb) FROM PUBLIC,r1_runtime;
