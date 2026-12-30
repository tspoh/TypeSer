-- Verify cascading direct object deletion in a_call_delete_obj:
-- 1. Automatic is_master=true published on characteristic value registers (demo_sku_value.sku$, demo_sku_value.property$).
-- 2. Hierarchical parent->child->grandchild cascade delete (top-down BeforeDelete, atomic rollback on leaf refusal,
--    predefined descendant refusal, and historical load-mode cycle termination without infinite recursion).
-- 3. Subordinate catalog cascade delete (single-ref owner$ and md_ref_union owner$, nested subordinate hierarchy,
--    top-down BeforeDelete, atomic rollback on refusal, and no cascade under in_load_mode=true).
-- 4. Master independent information register cleanup (dedicated characteristic register, shared md_ref_union register
--    for catalog + document from T-09, and periodic independent register with slice rebuild + BeforeWrite refusal rollback),
--    leaving non-master independent registers untouched and skipping master register cleanup in in_load_mode=true.
-- Runs against locally published demo_typeser; all mutations roll back.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL search_path = demo_typeser, pg_temp;
SET LOCAL client_min_messages = warning;
SET LOCAL plpgsql.check_asserts = on;
SET LOCAL typeser.environment = 'dev';

CREATE TEMP TABLE pub05_log(seq serial PRIMARY KEY, entry text NOT NULL) ON COMMIT DROP;
CREATE TEMP TABLE pub05_audit(event text NOT NULL, object_ref uuid NOT NULL) ON COMMIT DROP;
CREATE TEMP TABLE pub05_flags(refuse_reg_id text, refuse_obj_desc text) ON COMMIT DROP;
CREATE TEMP TABLE pub05_reassign(on_desc text, target_ref uuid, new_owner uuid) ON COMMIT DROP;
CREATE TEMP TABLE pub05_write_tariff(on_desc text, target_wh uuid) ON COMMIT DROP;
CREATE TEMP TABLE pub05_spawn_child(on_desc text, parent_wh uuid, spawn_desc text NOT NULL DEFAULT 'P17_SPAWNED_CHILD', max_spawns integer NOT NULL DEFAULT 5, spawned integer NOT NULL DEFAULT 0) ON COMMIT DROP;
CREATE TEMP TABLE pub05_spawn_ticket(on_desc text, owner_wh uuid, spawn_desc text NOT NULL DEFAULT 'P17_SPAWNED_TK', max_spawns integer NOT NULL DEFAULT 5, spawned integer NOT NULL DEFAULT 0) ON COMMIT DROP;
CREATE TEMP TABLE pub05_grow_unvisited(on_desc text, max_spawns integer NOT NULL DEFAULT 5, spawned integer NOT NULL DEFAULT 0) ON COMMIT DROP;
CREATE TEMP SEQUENCE pub05_spawn_seq;
CREATE TEMP TABLE pub05_on_delete_movement(doc_ref uuid NOT NULL, wh_ref uuid NOT NULL, sku_ref uuid NOT NULL, qty numeric NOT NULL, load_mode boolean NOT NULL DEFAULT false) ON COMMIT DROP;
CREATE TEMP TABLE pub05_on_delete_import(on_ref uuid NOT NULL, kind text NOT NULL, target_ref uuid NOT NULL) ON COMMIT DROP;
INSERT INTO pub05_flags VALUES (NULL, NULL);

ALTER FUNCTION a_event_log_emit(a_ctx,text,uuid,text,text,smallint,text) RENAME TO pub05_emit_orig;
CREATE FUNCTION a_event_log_emit(in_ctx a_ctx, in_event text, in_object uuid DEFAULT NULL, in_comment text DEFAULT '',
    in_presentation text DEFAULT '', in_level smallint DEFAULT 3, in_presentation_before text DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql AS $$
BEGIN
    IF in_object IS NOT NULL THEN INSERT INTO pub05_audit VALUES (in_event, in_object); END IF;
    RETURN pub05_emit_orig(in_ctx, in_event, in_object, in_comment, in_presentation, in_level, in_presentation_before);
END $$;

UPDATE a_type_map
   SET before_delete = ARRAY['event_pub05_before_delete'],
       on_delete = ARRAY['event_pub05_on_delete']
 WHERE type_name IN ('demo_warehouse', 'demo_feature_ticket', 'demo_sku', 'demo_sku_property', 'demo_attachment', 'demo_purchase_receipt', 'demo_sku_kind', 'demo_sku_kind_property');

UPDATE a_type_map
   SET before_write = ARRAY['event_pub05_reg_before_write'],
       on_write = ARRAY['event_pub05_reg_on_write']
 WHERE type_name IN ('demo_sku_value', 'demo_feat_tariff');

CREATE OR REPLACE FUNCTION a_before_delete_trigger_dispatch(in_trigger_name text, in_ctx a_ctx, in_result a_result, in_write_ctx a_delete_ctx)
RETURNS a_result LANGUAGE plpgsql AS $$
DECLARE
    tname text := (SELECT type_name FROM a_type_map WHERE id = in_write_ctx.type_id);
    obj_desc text;
    refuse_desc text := (SELECT refuse_obj_desc FROM pub05_flags);
    move_rule record;
    move_res a_result;
    move_saved jsonb;
    move_ver bigint;
    move_type_id text;
    tariff_rule record;
    tariff_type_id text;
    spawn_rule record;
    spawn_type_id text;
    grow_rule record;
    grow_child uuid;
BEGIN
    EXECUTE format('SELECT coalesce(to_jsonb(r)->>''description$'', to_jsonb(r)->>''code$'', '''') FROM %s r', in_write_ctx.old_data_rel) INTO obj_desc;
    INSERT INTO pub05_log(entry) VALUES ('BD:' || tname || ':' || obj_desc);
    IF refuse_desc IS NOT NULL AND obj_desc = refuse_desc THEN
        CALL a_log_error(in_result.msg, in_result.failed, 'PUB05 BeforeDelete refused ' || obj_desc);
    END IF;
    FOR move_rule IN SELECT * FROM pub05_reassign WHERE on_desc = obj_desc LOOP
        SELECT id INTO STRICT move_type_id FROM a_type_map WHERE type_name = 'demo_feature_ticket';
        SELECT version$ INTO STRICT move_ver FROM demo_feature_ticket WHERE ref$ = move_rule.target_ref;
        move_res := NULL; move_res.failed := false;
        CALL a_call_json_save_obj(in_ctx, move_res, move_type_id,
            jsonb_build_object('-1', move_rule.target_ref, '-16', move_ver, '-2', 'P05_MOVED_T2', '-8', move_rule.new_owner), move_saved);
        IF move_res.failed THEN
            RAISE EXCEPTION 'Reassign inside BeforeDelete failed: %', move_res.msg;
        END IF;
    END LOOP;
    FOR tariff_rule IN SELECT * FROM pub05_write_tariff WHERE on_desc = obj_desc LOOP
        SELECT id INTO STRICT tariff_type_id FROM a_type_map WHERE type_name = 'demo_feat_tariff';
        move_res := NULL; move_res.failed := false;
        CALL a_call_json_info_register(in_ctx, move_res, tariff_type_id, 'write',
            jsonb_build_array(jsonb_build_object('-13', '2026-05-01T00:00:00Z', '1', tariff_rule.target_wh, '2', 77)),
            '{}'::jsonb, move_saved);
        IF move_res.failed THEN
            RAISE EXCEPTION 'Tariff write inside BeforeDelete failed: %', move_res.msg;
        END IF;
    END LOOP;
    FOR spawn_rule IN SELECT ctid, * FROM pub05_spawn_child WHERE on_desc = obj_desc LOOP
        IF spawn_rule.spawned >= spawn_rule.max_spawns THEN
            RAISE EXCEPTION 'Unbounded parent$ cascade loop detected for %', obj_desc;
        END IF;
        PERFORM nextval('pg_temp.pub05_spawn_seq');
        UPDATE pub05_spawn_child SET spawned = spawned + 1 WHERE ctid = spawn_rule.ctid;
        SELECT id INTO STRICT spawn_type_id FROM a_type_map WHERE type_name = 'demo_warehouse';
        move_res := NULL; move_res.failed := false;
        CALL a_call_json_save_obj(in_ctx, move_res, spawn_type_id,
            jsonb_build_object('-2', spawn_rule.spawn_desc, '-3', 'P17C' || (spawn_rule.spawned + 1)::text, '-6', spawn_rule.parent_wh), move_saved);
        IF move_res.failed THEN
            RAISE EXCEPTION 'Spawn child inside BeforeDelete failed: %', move_res.msg;
        END IF;
    END LOOP;
    FOR spawn_rule IN SELECT ctid, * FROM pub05_spawn_ticket WHERE on_desc = obj_desc LOOP
        IF spawn_rule.spawned >= spawn_rule.max_spawns THEN
            RAISE EXCEPTION 'Unbounded owner$ cascade loop detected for %', obj_desc;
        END IF;
        PERFORM nextval('pg_temp.pub05_spawn_seq');
        UPDATE pub05_spawn_ticket SET spawned = spawned + 1 WHERE ctid = spawn_rule.ctid;
        SELECT id INTO STRICT spawn_type_id FROM a_type_map WHERE type_name = 'demo_feature_ticket';
        move_res := NULL; move_res.failed := false;
        CALL a_call_json_save_obj(in_ctx, move_res, spawn_type_id,
            jsonb_build_object('-2', spawn_rule.spawn_desc, '-8', spawn_rule.owner_wh), move_saved);
        IF move_res.failed THEN
            RAISE EXCEPTION 'Spawn ticket inside BeforeDelete failed: %', move_res.msg;
        END IF;
    END LOOP;
    FOR grow_rule IN SELECT ctid, * FROM pub05_grow_unvisited WHERE on_desc = obj_desc LOOP
        SELECT ref$ INTO grow_child FROM demo_warehouse WHERE parent$ = in_write_ctx.ref ORDER BY ref$ LIMIT 1;
        IF grow_child IS NOT NULL THEN
            IF grow_rule.spawned >= grow_rule.max_spawns THEN
                RAISE EXCEPTION 'Unbounded unvisited-branch cascade growth detected for %', obj_desc;
            END IF;
            PERFORM nextval('pg_temp.pub05_spawn_seq');
            UPDATE pub05_grow_unvisited SET spawned = spawned + 1 WHERE ctid = grow_rule.ctid;
            SELECT id INTO STRICT spawn_type_id FROM a_type_map WHERE type_name = 'demo_warehouse';
            move_res := NULL; move_res.failed := false;
            CALL a_call_json_save_obj(in_ctx, move_res, spawn_type_id,
                jsonb_build_object('-2', grow_rule.on_desc, '-7', true, '-6', grow_child), move_saved);
            IF move_res.failed THEN
                RAISE EXCEPTION 'Grow unvisited branch inside BeforeDelete failed: %', move_res.msg;
            END IF;
        END IF;
    END LOOP;
    RETURN in_result;
END $$;

CREATE OR REPLACE FUNCTION a_on_delete_trigger_dispatch(in_trigger_name text, in_ctx a_ctx, in_result a_result, in_write_ctx a_delete_ctx)
RETURNS a_result LANGUAGE plpgsql AS $$
DECLARE
    tname text := (SELECT type_name FROM a_type_map WHERE id = in_write_ctx.type_id);
    obj_desc text;
    mv_rule record;
    mv_row demo_sku_stock;
    mv_rows demo_sku_stock[];
    mv_res a_result;
    imp_rule record;
    imp_type_id text;
    imp_saved jsonb;
BEGIN
    EXECUTE format('SELECT coalesce(to_jsonb(r)->>''description$'', to_jsonb(r)->>''code$'', '''') FROM %s r', in_write_ctx.old_data_rel) INTO obj_desc;
    INSERT INTO pub05_log(entry) VALUES ('OD:' || tname || ':' || obj_desc);
    FOR mv_rule IN SELECT * FROM pub05_on_delete_movement WHERE doc_ref = in_write_ctx.ref LOOP
        mv_row := NULL;
        mv_row.is_debit$ := true;
        mv_row.active$ := true;
        mv_row.rn$ := 1;
        mv_row.period$ := localtimestamp;
        mv_row.recorder$ := mv_rule.doc_ref;
        mv_row.warehouse$ := mv_rule.wh_ref;
        mv_row.sku$ := mv_rule.sku_ref;
        mv_row.quantity$ := mv_rule.qty;
        mv_rows := ARRAY[mv_row];
        CALL a_call_save_register_set(in_ctx, in_result, mv_rule.doc_ref, mv_rows, 'replace', NULL, mv_rule.load_mode);
        IF in_result.failed THEN RETURN in_result; END IF;
    END LOOP;
    FOR imp_rule IN SELECT * FROM pub05_on_delete_import WHERE on_ref = in_write_ctx.ref LOOP
        ASSERT NOT EXISTS (SELECT FROM demo_warehouse WHERE ref$ = imp_rule.target_ref),
            'Cascaded child must already be removed before root OnDelete import';
        PERFORM nextval('pg_temp.pub05_spawn_seq');
        IF imp_rule.kind = 'owner' THEN
            SELECT id INTO STRICT imp_type_id FROM a_type_map WHERE type_name = 'demo_feature_ticket' AND t_typ = 't';
            CALL a_call_json_save_obj(in_ctx, in_result, imp_type_id, jsonb_build_object(
                '-1', a_uuid_v7(right(imp_type_id, 4)), '-2', 'P31_IMP_TK', '-8', imp_rule.target_ref
            ), imp_saved, in_load_mode => true);
        ELSIF imp_rule.kind = 'parent' THEN
            SELECT id INTO STRICT imp_type_id FROM a_type_map WHERE type_name = 'demo_warehouse' AND t_typ = 't';
            CALL a_call_json_save_obj(in_ctx, in_result, imp_type_id, jsonb_build_object(
                '-1', a_uuid_v7(right(imp_type_id, 4)), '-2', 'P31_IMP_CH', '-3', 'P31CH', '-6', imp_rule.target_ref
            ), imp_saved, in_load_mode => true);
        ELSIF imp_rule.kind = 'master' THEN
            SELECT id INTO STRICT imp_type_id FROM a_type_map WHERE type_name = 'demo_feat_tariff' AND t_typ = 't';
            CALL a_call_json_info_register(in_ctx, in_result, imp_type_id, 'write',
                jsonb_build_array(jsonb_build_object('-13', '2026-06-01T00:00:00Z', '1', imp_rule.target_ref, '2', 99)),
                '{}'::jsonb, imp_saved, NULL, true);
        ELSE
            RAISE EXCEPTION 'Unknown pub05_on_delete_import kind: %', imp_rule.kind;
        END IF;
        IF in_result.failed THEN RETURN in_result; END IF;
    END LOOP;
    RETURN in_result;
END $$;

CREATE OR REPLACE FUNCTION a_register_before_write_trigger_dispatch(in_trigger_name text, in_ctx a_ctx, in_result a_result, in_write_ctx a_register_before_write_ctx,
    in_old_rows anyarray, INOUT in_new_rows anyarray, OUT result a_result, OUT write_state jsonb)
RETURNS record LANGUAGE plpgsql AS $$
DECLARE
    tname text := (SELECT type_name FROM a_type_map WHERE id = in_write_ctx.type_id);
    cnt integer;
    refuse_id text := (SELECT refuse_reg_id FROM pub05_flags);
BEGIN
    cnt:=cardinality(in_old_rows);
    INSERT INTO pub05_log(entry) VALUES ('RBW:' || tname || ':' || in_write_ctx.operation || ':' || cnt);
    IF refuse_id IS NOT NULL AND in_write_ctx.type_id = refuse_id THEN
        CALL a_log_error(in_result.msg, in_result.failed, 'PUB05 Register BeforeWrite refused ' || tname);
    END IF;
    write_state:=in_write_ctx.write_state;
    result:=in_result;
END $$;

CREATE OR REPLACE FUNCTION a_register_on_write_trigger_dispatch(in_trigger_name text, in_ctx a_ctx, in_result a_result, in_write_ctx a_register_on_write_ctx,
    in_old_rows anyarray, in_stored_rows anyarray, INOUT in_memory_rows anyarray, OUT result a_result, OUT write_state jsonb)
RETURNS record LANGUAGE plpgsql AS $$
DECLARE
    tname text := (SELECT type_name FROM a_type_map WHERE id = in_write_ctx.type_id);
    cnt integer;
BEGIN
    cnt:=cardinality(in_stored_rows);
    INSERT INTO pub05_log(entry) VALUES ('ROW:' || tname || ':' || in_write_ctx.operation || ':' || cnt);
    write_state:=in_write_ctx.write_state;
    result:=in_result;
END $$;

CREATE FUNCTION pg_temp.pub05_actor() RETURNS a_ctx LANGUAGE plpgsql AS $$
DECLARE actor a_ctx;
BEGIN
    SELECT id INTO STRICT actor.current_user_ref FROM a_auth_user WHERE email = '1@localhost' AND dba;
    actor.real_user_ref := actor.current_user_ref;
    actor.is_debug := true;
    actor.site := a_runtime_site_ref(2::smallint);
    CALL a_set_user_context(actor);
    RETURN actor;
END $$;

DO $pub05$
DECLARE
    actor a_ctx := pg_temp.pub05_actor();
    r a_result;
    removed boolean;
    wh_id text := (SELECT id FROM a_type_map WHERE type_name = 'demo_warehouse');
    ticket_id text := (SELECT id FROM a_type_map WHERE type_name = 'demo_feature_ticket');
    sku_id text := (SELECT id FROM a_type_map WHERE type_name = 'demo_sku');
    prop_id text := (SELECT id FROM a_type_map WHERE type_name = 'demo_sku_property');
    att_id text := (SELECT id FROM a_type_map WHERE type_name = 'demo_attachment');
    doc_id text := (SELECT id FROM a_type_map WHERE type_name = 'demo_purchase_receipt');
    tariff_id text := (SELECT id FROM a_type_map WHERE type_name = 'demo_feat_tariff');
    sku_val_id text := (SELECT id FROM a_type_map WHERE type_name = 'demo_sku_value');
    saved jsonb;
    wh_f1 uuid; wh_f2 uuid; wh_it uuid;
    t1 uuid; t2 uuid;
    sku_ref uuid; prop_ref uuid; att_ref uuid; doc_ref uuid;
    wh_row demo_warehouse;
    sku_row demo_sku;
    prop_row demo_sku_property;
    doc_row demo_purchase_receipt;
    log_entries text[];
    queue_oids oid[];
    queue_oid oid;
    queue_empty boolean;
    shared_reg_id text := '13996';
    shared_union_id text := '3997';
    non_master_reg_id text := '13998';
BEGIN
    -- 1. Save to PG must automatically publish is_master = true on characteristic binding dimensions
    ASSERT (SELECT bool_and(is_master) FROM a_type_field_map WHERE owner_name = 'demo_sku_value' AND field_name IN ('sku$', 'property$')),
        'Characteristic binding dimensions must be published with is_master = true';
    ASSERT (SELECT NOT is_master FROM a_type_field_map WHERE owner_name = 'demo_feat_tariff' AND field_name = 'warehouse$'),
        'Ordinary independent register dimensions default to is_master = false';

    -- 2. Hierarchical cascade (F1 -> F2 -> It) + subordinate catalog (demo_feature_ticket under F1 & F2)
    --    + non-master periodic register (demo_feat_tariff) untouched when is_master=false
    r.failed := false;
    CALL a_call_json_save_obj(actor, r, wh_id, '{"-2":"P05_F1","-7":true}', saved);
    ASSERT NOT r.failed, r.msg::text; wh_f1 := (saved->>'-1')::uuid;
    CALL a_call_json_save_obj(actor, r, wh_id, jsonb_build_object('-2','P05_F2','-7',true,'-6',wh_f1), saved);
    ASSERT NOT r.failed, r.msg::text; wh_f2 := (saved->>'-1')::uuid;
    CALL a_call_json_save_obj(actor, r, wh_id, jsonb_build_object('-2','P05_IT','-3','P05IT1','-6',wh_f2), saved);
    ASSERT NOT r.failed, r.msg::text; wh_it := (saved->>'-1')::uuid;
    CALL a_call_json_save_obj(actor, r, ticket_id, jsonb_build_object('-2','P05_T1','-8',wh_f1), saved);
    ASSERT NOT r.failed, r.msg::text; t1 := (saved->>'-1')::uuid;
    CALL a_call_json_save_obj(actor, r, ticket_id, jsonb_build_object('-2','P05_T2','-8',wh_f2), saved);
    ASSERT NOT r.failed, r.msg::text; t2 := (saved->>'-1')::uuid;
    INSERT INTO demo_feat_tariff(period$, warehouse$, rate$) VALUES ('2026-05-01', wh_f1, 42);

    -- 2a. Subordinate BeforeDelete refusal rolls back entire cascade atomically with zero delete audit notices
    UPDATE pub05_flags SET refuse_obj_desc = 'P05_T2', refuse_reg_id = NULL;
    TRUNCATE pub05_log; TRUNCATE pub05_audit;
    SELECT * INTO STRICT wh_row FROM demo_warehouse WHERE ref$ = wh_f1;
    r := NULL; r.failed := false;
    CALL a_call_delete_obj(actor, r, wh_row, removed);
    ASSERT r.failed AND NOT removed AND r.msg::text LIKE '%PUB05 BeforeDelete refused P05_T2%', r.msg::text;
    ASSERT (SELECT count(*) = 3 FROM demo_warehouse WHERE ref$ IN (wh_f1, wh_f2, wh_it)), 'Rollback must preserve all hierarchy nodes';
    ASSERT (SELECT count(*) = 2 FROM demo_feature_ticket WHERE ref$ IN (t1, t2)), 'Rollback must preserve all subordinates';
    ASSERT NOT EXISTS (SELECT FROM pub05_audit WHERE event = '_$Data$_.Delete'), 'Rolled-back delete must emit zero audit notices';
    SELECT array_agg(oid ORDER BY oid) INTO queue_oids
      FROM pg_class WHERE relnamespace = pg_my_temp_schema() AND relkind = 'r'
       AND relname ~ '^a_del_(audit|nested|watch)_[0-9a-f]{32}$';
    ASSERT cardinality(queue_oids) = 3 AND nullif(current_setting('r1.delete_audit_token', true), '') IS NULL,
        'Refusal should release one reusable set of audit tables';

    -- 2b. Full cascade succeeds top-down, deletes hierarchy + subordinates, leaves non-master tariff untouched
    UPDATE pub05_flags SET refuse_obj_desc = NULL, refuse_reg_id = NULL;
    TRUNCATE pub05_log; TRUNCATE pub05_audit;
    -- Roll a successful root back to a savepoint. Its sequence advances even
    -- though the rows, audit entries and transaction-local settings roll back.
    BEGIN
        r := NULL; r.failed := false;
        CALL a_call_delete_obj(actor, r, wh_row, removed);
        ASSERT NOT r.failed AND removed AND (SELECT count(*) = 5 FROM pub05_audit WHERE event = '_$Data$_.Delete');
        RAISE EXCEPTION USING ERRCODE = 'P0501', MESSAGE = 'Rollback test cascade';
    EXCEPTION WHEN SQLSTATE 'P0501' THEN NULL;
    END;
    ASSERT NOT EXISTS (TABLE pub05_audit) AND EXISTS (SELECT FROM demo_warehouse WHERE ref$ = wh_f1);
    r := NULL; r.failed := false;
    CALL a_call_delete_obj(actor, r, wh_row, removed);
    ASSERT NOT r.failed AND removed, r.msg::text;
    ASSERT NOT EXISTS (SELECT FROM demo_warehouse WHERE ref$ IN (wh_f1, wh_f2, wh_it)), 'All hierarchy nodes must be deleted';
    ASSERT NOT EXISTS (SELECT FROM demo_feature_ticket WHERE ref$ IN (t1, t2)), 'All subordinates must be deleted';
    ASSERT EXISTS (SELECT FROM demo_feat_tariff WHERE warehouse$ = wh_f1), 'Non-master register rows must remain untouched';
    SELECT array_agg(entry ORDER BY seq) INTO log_entries FROM pub05_log WHERE entry LIKE 'BD:%';
    ASSERT log_entries = ARRAY['BD:demo_warehouse:P05_F1','BD:demo_warehouse:P05_F2','BD:demo_warehouse:P05_IT','BD:demo_feature_ticket:P05_T2','BD:demo_feature_ticket:P05_T1'],
        format('Unexpected top-down BeforeDelete order: %s', log_entries);
    ASSERT (SELECT count(*) = 5 FROM pub05_audit WHERE event = '_$Data$_.Delete'), 'All 5 deleted objects must emit Delete audit';
    DELETE FROM demo_feat_tariff WHERE warehouse$ = wh_f1;

    -- 3. Explicit master$=true on periodic independent register (demo_feat_tariff) clears rows & slices,
    --    and rolls back entire owner delete when register BeforeWrite refuses!
    UPDATE a_type_field_map SET is_master = true WHERE owner_id = tariff_id AND field_name = 'warehouse$';
    r := NULL; r.failed := false;
    CALL a_call_json_save_obj(actor, r, wh_id, '{"-2":"P05_TARIFF_WH","-3":"P05TWH"}', saved);
    ASSERT NOT r.failed, r.msg::text; wh_f1 := (saved->>'-1')::uuid;
    CALL a_call_json_info_register(actor, r, tariff_id, 'write',
        jsonb_build_array(jsonb_build_object('-13', '2026-05-01T00:00:00Z', '1', wh_f1, '2', 77)), '{}'::jsonb, saved);
    ASSERT NOT r.failed, r.msg::text;
    ASSERT EXISTS (SELECT FROM "demo_feat_tariff$slice_last" WHERE warehouse$ = wh_f1), 'Periodic slice_last must exist before delete';

    UPDATE pub05_flags SET refuse_reg_id = tariff_id, refuse_obj_desc = NULL;
    SELECT * INTO STRICT wh_row FROM demo_warehouse WHERE ref$ = wh_f1;
    r := NULL; r.failed := false;
    CALL a_call_delete_obj(actor, r, wh_row, removed);
    ASSERT r.failed AND NOT removed AND r.msg::text LIKE '%PUB05 Register BeforeWrite refused demo_feat_tariff%', r.msg::text;
    ASSERT EXISTS (SELECT FROM demo_warehouse WHERE ref$ = wh_f1) AND EXISTS (SELECT FROM demo_feat_tariff WHERE warehouse$ = wh_f1),
        'Master register BeforeWrite refusal must roll back owner delete';

    UPDATE pub05_flags SET refuse_reg_id = NULL, refuse_obj_desc = NULL;
    TRUNCATE pub05_log;
    r := NULL; r.failed := false;
    CALL a_call_delete_obj(actor, r, wh_row, removed);
    ASSERT NOT r.failed AND removed, r.msg::text;
    ASSERT NOT EXISTS (SELECT FROM demo_warehouse WHERE ref$ = wh_f1)
       AND NOT EXISTS (SELECT FROM demo_feat_tariff WHERE warehouse$ = wh_f1)
       AND NOT EXISTS (SELECT FROM "demo_feat_tariff$slice_last" WHERE warehouse$ = wh_f1),
        'Master periodic register rows and slice_last must be cleaned up on owner delete';
    ASSERT EXISTS (SELECT FROM pub05_log WHERE entry = 'RBW:demo_feat_tariff:delete:1')
       AND EXISTS (SELECT FROM pub05_log WHERE entry = 'ROW:demo_feat_tariff:delete:1'),
        'Master register BeforeWrite and OnWrite must run on cascade delete';
    ASSERT (SELECT count(*) = 6 AND count(DISTINCT object_ref) = 6 FROM pub05_audit WHERE event = '_$Data$_.Delete'),
        'Each root must emit only its own successful deletes';
    ASSERT nullif(current_setting('r1.delete_audit_token', true), '') IS NULL;
    ASSERT queue_oids = (SELECT array_agg(oid ORDER BY oid)
        FROM pg_class WHERE relnamespace = pg_my_temp_schema() AND relkind = 'r'
        AND relname ~ '^a_del_(audit|nested|watch)_[0-9a-f]{32}$'), 'Root deletes must reuse the same physical tables';
    FOREACH queue_oid IN ARRAY queue_oids LOOP
        EXECUTE format('SELECT NOT EXISTS (TABLE %s)', queue_oid::regclass) INTO queue_empty;
        ASSERT queue_empty, 'A completed delete left rows in its reusable tables';
    END LOOP;

    -- 4. Dedicated characteristic register (demo_sku_value) + md_ref_union subordinate (demo_attachment)
    --    for catalog (demo_sku) AND characteristic plan (demo_sku_property)
    r := NULL; r.failed := false;
    SELECT * INTO STRICT sku_row FROM demo_sku WHERE NOT is_group$ LIMIT 1;
    sku_row.ref$ := NULL; sku_row.version$ := 0; sku_row.code$ := 0; sku_row.description$ := 'P05_SKU';
    CALL a_call_save_obj(actor, r, sku_row);
    ASSERT NOT r.failed, r.msg::text; sku_ref := sku_row.ref$;
    att_ref := a_uuid_v7(right(att_id, 4)::a_table_id_domain);
    INSERT INTO demo_attachment(ref$, version$, description$, owner$, file_name$, file$, created_by$, created_at$, updated_by$, updated_at$)
    VALUES (att_ref, 0, 'P05_ATT', sku_ref, 'p05.txt', 1, actor.current_user_ref, now(), actor.current_user_ref, now());
    INSERT INTO a_blob(owner, field_id, version, mime, data)
    VALUES (att_ref, 1, 1, (SELECT ref$ FROM sys_mime_type LIMIT 1), 'p05-bytes'::bytea);
    SELECT * INTO STRICT prop_row FROM demo_sku_property LIMIT 1;
    prop_row.ref$ := NULL; prop_row.version$ := 0; prop_row.description$ := 'P05_PROP';
    prop_row.predefined_name$ := NULL;
    CALL a_call_save_obj(actor, r, prop_row);
    ASSERT NOT r.failed, r.msg::text; prop_ref := prop_row.ref$;
    INSERT INTO demo_sku_value(sku$, property$, value$) VALUES (sku_ref, prop_ref, jsonb_populate_record(NULL::demo_sku_property_value, '{"s":"val1"}'));

    -- 4a. Deleting demo_sku clears demo_sku_value AND cascades md_ref_union subordinate demo_attachment
    SELECT * INTO STRICT sku_row FROM demo_sku WHERE ref$ = sku_ref;
    r := NULL; r.failed := false;
    CALL a_call_delete_obj(actor, r, sku_row, removed);
    ASSERT NOT r.failed AND removed, r.msg::text;
    ASSERT NOT EXISTS (SELECT FROM demo_sku WHERE ref$ = sku_ref)
       AND NOT EXISTS (SELECT FROM demo_attachment WHERE ref$ = att_ref)
       AND NOT EXISTS (SELECT FROM a_blob WHERE owner = att_ref)
       AND NOT EXISTS (SELECT FROM demo_sku_value WHERE sku$ = sku_ref),
        'Deleting SKU must delete union-owner attachment, its blob, and characteristic values';

    -- 4b. Deleting characteristic type plan item (demo_sku_property) clears demo_sku_value (property$ is master)
    SELECT * INTO STRICT sku_row FROM demo_sku WHERE NOT is_group$ LIMIT 1;
    sku_row.ref$ := NULL; sku_row.version$ := 0; sku_row.code$ := 0; sku_row.description$ := 'P05_SKU2';
    CALL a_call_save_obj(actor, r, sku_row);
    ASSERT NOT r.failed, r.msg::text; sku_ref := sku_row.ref$;
    INSERT INTO demo_sku_value(sku$, property$, value$) VALUES (sku_ref, prop_ref, jsonb_populate_record(NULL::demo_sku_property_value, '{"s":"val2"}'));
    SELECT * INTO STRICT prop_row FROM demo_sku_property WHERE ref$ = prop_ref;
    r := NULL; r.failed := false;
    CALL a_call_delete_obj(actor, r, prop_row, removed);
    ASSERT NOT r.failed AND removed, r.msg::text;
    ASSERT NOT EXISTS (SELECT FROM demo_sku_property WHERE ref$ = prop_ref)
       AND NOT EXISTS (SELECT FROM demo_sku_value WHERE property$ = prop_ref),
        'Deleting characteristic definition must delete its value rows';

    -- 5. Shared md_ref_union master register (T-09 Variant B) for BOTH md_catalog and md_document + load_mode check
    EXECUTE format('CREATE DOMAIN p05_shared_owner AS uuid CHECK (VALUE::text ~ ''(%s|%s)$'')', right(sku_id, 4), right(doc_id, 4));
    INSERT INTO a_type_map(id, t_typ, typ, type_name, pg_object_kind, sites, reference_type_ids, before_write, on_write, before_delete, on_delete)
    VALUES (shared_union_id, 'u', 'md_ref_union', 'p05_shared_owner', 'domain', ARRAY[actor.site], ARRAY[sku_id, doc_id], '{}', '{}', '{}', '{}');

    EXECUTE format('CREATE TABLE p05_shared_master (object$ p05_shared_owner NOT NULL, property$ %I NOT NULL, value$ %I NOT NULL, PRIMARY KEY (object$, property$))',
        (SELECT field_type_name FROM a_type_field_map WHERE owner_name='demo_sku_value' AND field_name='property$'),
        (SELECT field_type_name FROM a_type_field_map WHERE owner_name='demo_sku_value' AND field_name='value$'));
    INSERT INTO a_type_map(id, t_typ, typ, type_name, sites, class_oid, pg_object_kind, before_write, on_write, before_delete, on_delete)
    VALUES (shared_reg_id, 't', 'md_independent_info_register', 'p05_shared_master', ARRAY[actor.site], 'p05_shared_master'::regclass, 'table',
            ARRAY['event_pub05_reg_before_write'], ARRAY['event_pub05_reg_on_write'], '{}', '{}');
    INSERT INTO a_type_field_map(owner_id, owner_t_typ, owner_name, owner_typ, pg_object_kind, class_oid, field_id, field_name, field_typ, attnum, field_type_id, field_type_name, field_type_t_typ, field_type_typ, included_in_representation, indexing, is_master)
    SELECT shared_reg_id, 't'::a_t_typ, 'p05_shared_master', 'md_independent_info_register', 'table', 'p05_shared_master'::regclass,
        v.fid, v.fname, v.ftyp::a_attr_typ, a.attnum, v.tid, v.tname, v.ttyp, v.mtyp, false, 'Auto', v.master
    FROM (VALUES
        ('1', 'object$', 'd', shared_union_id, 'p05_shared_owner', 'u'::a_t_typ, 'md_ref_union'::a_type_typ, true),
        ('2', 'property$', 'd', (SELECT field_type_id FROM a_type_field_map WHERE owner_name='demo_sku_value' AND field_name='property$'),
            (SELECT field_type_name FROM a_type_field_map WHERE owner_name='demo_sku_value' AND field_name='property$'), 'f'::a_t_typ, 'md_characteristic_type_plan'::a_type_typ, true),
        ('3', 'value$', 'i', (SELECT field_type_id FROM a_type_field_map WHERE owner_name='demo_sku_value' AND field_name='value$'),
            (SELECT field_type_name FROM a_type_field_map WHERE owner_name='demo_sku_value' AND field_name='value$'), 'c'::a_t_typ, 'md_scalar_ref_union'::a_type_typ, false)
    ) v(fid, fname, ftyp, tid, tname, ttyp, mtyp, master)
    JOIN pg_attribute a ON a.attrelid = 'p05_shared_master'::regclass AND a.attname = v.fname;

    prop_ref := (SELECT ref$::uuid FROM demo_sku_property LIMIT 1);
    SELECT * INTO STRICT doc_row FROM demo_purchase_receipt LIMIT 1;
    doc_row.ref$ := NULL; doc_row.version$ := 0; doc_row.code$ := ''; doc_row.posted$ := false; doc_row.is_deleted$ := false;
    r := NULL; r.failed := false;
    CALL a_call_save_obj(actor, r, doc_row);
    ASSERT NOT r.failed, r.msg::text; doc_ref := doc_row.ref$;
    INSERT INTO p05_shared_master VALUES
        (sku_ref, prop_ref, jsonb_populate_record(NULL::demo_sku_property_value, '{"s":"sku-row"}')),
        (doc_ref, prop_ref, jsonb_populate_record(NULL::demo_sku_property_value, '{"s":"doc-row"}'));

    -- 5a. Deleting document clears ONLY doc_ref in shared md_ref_union register, preserving sku_ref
    r := NULL; r.failed := false;
    CALL a_call_delete_obj(actor, r, doc_row, removed);
    ASSERT NOT r.failed AND removed, r.msg::text;
    ASSERT NOT EXISTS (SELECT FROM p05_shared_master WHERE object$ = doc_ref)
       AND EXISTS (SELECT FROM p05_shared_master WHERE object$ = sku_ref),
        'Deleting document must delete only its rows in shared md_ref_union master register';

    -- 5b. Load-mode delete leaves master register rows AND subordinates untouched
    att_ref := a_uuid_v7(right(att_id, 4)::a_table_id_domain);
    INSERT INTO demo_attachment(ref$, version$, description$, owner$, file_name$, file$, created_by$, created_at$, updated_by$, updated_at$)
    VALUES (att_ref, 0, 'P05_LOAD_ATT', sku_ref, 'p05-load.txt', 1, actor.current_user_ref, now(), actor.current_user_ref, now());
    SELECT * INTO STRICT sku_row FROM demo_sku WHERE ref$ = sku_ref;
    r := NULL; r.failed := false;
    CALL a_call_delete_obj(actor, r, sku_row, removed, in_load_mode => true);
    ASSERT NOT r.failed AND removed, r.msg::text;
    ASSERT NOT EXISTS (SELECT FROM demo_sku WHERE ref$ = sku_ref)
       AND EXISTS (SELECT FROM demo_attachment WHERE ref$ = att_ref)
       AND EXISTS (SELECT FROM p05_shared_master WHERE object$ = sku_ref),
        'in_load_mode delete must NOT cascade subordinates or master register rows';

    -- 6. Historical load-mode parent cycle (F1 <-> F2) terminates cleanly without infinite recursion
    r := NULL; r.failed := false;
    CALL a_call_json_save_obj(actor, r, wh_id, '{"-2":"P05_CYC1","-7":true}', saved);
    ASSERT NOT r.failed, r.msg::text; wh_f1 := (saved->>'-1')::uuid;
    CALL a_call_json_save_obj(actor, r, wh_id, '{"-2":"P05_CYC2","-7":true}', saved);
    ASSERT NOT r.failed, r.msg::text; wh_f2 := (saved->>'-1')::uuid;
    UPDATE demo_warehouse SET parent$ = wh_f2 WHERE ref$ = wh_f1;
    UPDATE demo_warehouse SET parent$ = wh_f1 WHERE ref$ = wh_f2;
    SELECT * INTO STRICT wh_row FROM demo_warehouse WHERE ref$ = wh_f1;
    CALL a_call_delete_obj(actor, r, wh_row, removed);
    ASSERT NOT r.failed AND removed AND NOT EXISTS (SELECT FROM demo_warehouse WHERE ref$ IN (wh_f1, wh_f2)),
        'Deleting a historical parent cycle must terminate cleanly and remove both nodes';

    -- 7. Deleting a folder containing a predefined item refuses and rolls back the entire cascade
    r := NULL; r.failed := false;
    CALL a_call_json_save_obj(actor, r, wh_id, '{"-2":"P05_PREDEF_PARENT","-7":true}', saved);
    ASSERT NOT r.failed, r.msg::text; wh_f1 := (saved->>'-1')::uuid;
    UPDATE demo_warehouse SET parent$ = wh_f1 WHERE predefined_name$ = 'north$';
    SELECT * INTO STRICT wh_row FROM demo_warehouse WHERE ref$ = wh_f1;
    CALL a_call_delete_obj(actor, r, wh_row, removed);
    ASSERT r.failed AND NOT removed AND r.msg::text LIKE '%Predefined objects cannot be deleted%'
       AND EXISTS (SELECT FROM demo_warehouse WHERE ref$ = wh_f1)
       AND EXISTS (SELECT FROM demo_warehouse WHERE predefined_name$ = 'north$'),
        'Predefined child must block and roll back folder cascade delete';

    -- 8. Master independent register with constrained resource/attribute domains (min_value >= 1, regexp ^[A-Z]{3}$)
    --    must delete cleanly without materializing invalid 0 / '' defaults for omitted non-key columns.
    EXECUTE 'CREATE DOMAIN p05_pos_num AS numeric(6,0) CHECK (VALUE >= 1)';
    EXECUTE 'CREATE DOMAIN p05_code3 AS varchar(3) CHECK (VALUE ~ ''^[A-Z]{3}$'')';
    INSERT INTO a_type_map(id, t_typ, typ, type_name, pg_object_kind, sites, before_write, on_write, before_delete, on_delete)
    VALUES ('13991', 'd', 'md_number', 'p05_pos_num', 'domain', ARRAY[actor.site], '{}', '{}', '{}', '{}'),
           ('13992', 'd', 'md_string', 'p05_code3', 'domain', ARRAY[actor.site], '{}', '{}', '{}', '{}');
    EXECUTE format('CREATE TABLE p05_constrained_master (wh$ %I NOT NULL, qty$ p05_pos_num NOT NULL, tag$ p05_code3 NOT NULL, PRIMARY KEY (wh$))',
        (SELECT field_type_name FROM a_type_field_map WHERE owner_name='demo_feat_tariff' AND field_name='warehouse$'));
    INSERT INTO a_type_map(id, t_typ, typ, type_name, sites, class_oid, pg_object_kind, before_write, on_write, before_delete, on_delete)
    VALUES ('13993', 't', 'md_independent_info_register', 'p05_constrained_master', ARRAY[actor.site], 'p05_constrained_master'::regclass, 'table',
            ARRAY['event_pub05_reg_before_write'], ARRAY['event_pub05_reg_on_write'], '{}', '{}');
    INSERT INTO a_type_field_map(owner_id, owner_t_typ, owner_name, owner_typ, pg_object_kind, class_oid, field_id, field_name, field_typ, attnum, field_type_id, field_type_name, field_type_t_typ, field_type_typ, included_in_representation, indexing, is_master)
    SELECT '13993', 't'::a_t_typ, 'p05_constrained_master', 'md_independent_info_register', 'table', 'p05_constrained_master'::regclass,
        v.fid, v.fname, v.ftyp::a_attr_typ, a.attnum, v.tid, v.tname, v.ttyp, v.mtyp, false, 'Auto', v.master
    FROM (VALUES
        ('1', 'wh$', 'd', (SELECT field_type_id FROM a_type_field_map WHERE owner_name='demo_feat_tariff' AND field_name='warehouse$'),
            (SELECT field_type_name FROM a_type_field_map WHERE owner_name='demo_feat_tariff' AND field_name='warehouse$'), 'f'::a_t_typ, 'md_catalog'::a_type_typ, true),
        ('2', 'qty$', 'r', '13991', 'p05_pos_num', 'd'::a_t_typ, 'md_number'::a_type_typ, false),
        ('3', 'tag$', 'i', '13992', 'p05_code3', 'd'::a_t_typ, 'md_string'::a_type_typ, false)
    ) v(fid, fname, ftyp, tid, tname, ttyp, mtyp, master)
    JOIN pg_attribute a ON a.attrelid = 'p05_constrained_master'::regclass AND a.attname = v.fname;

    r := NULL; r.failed := false;
    CALL a_call_json_save_obj(actor, r, wh_id, '{"-2":"P05_CONSTRAINED_WH","-3":"P05CWH"}', saved);
    ASSERT NOT r.failed, r.msg::text; wh_f1 := (saved->>'-1')::uuid;
    INSERT INTO p05_constrained_master(wh$, qty$, tag$) VALUES (wh_f1, 5, 'ABC');
    SELECT * INTO STRICT wh_row FROM demo_warehouse WHERE ref$ = wh_f1;
    CALL a_call_delete_obj(actor, r, wh_row, removed);
    ASSERT NOT r.failed AND removed
       AND NOT EXISTS (SELECT FROM demo_warehouse WHERE ref$ = wh_f1)
       AND NOT EXISTS (SELECT FROM p05_constrained_master WHERE wh$ = wh_f1),
        format('Constrained master register delete failed: %s', r.msg);

    -- 9. POST208-02: intra-transaction owner$ transfer during cascade must preserve the moved subordinate
    --    at its new owner without invoking BeforeDelete on it.
    r := NULL; r.failed := false;
    CALL a_call_json_save_obj(actor, r, wh_id, '{"-2":"P05_OWN_A","-3":"P05OWA"}', saved);
    ASSERT NOT r.failed, r.msg::text; wh_f1 := (saved->>'-1')::uuid;
    CALL a_call_json_save_obj(actor, r, wh_id, '{"-2":"P05_OWN_B","-3":"P05OWB"}', saved);
    ASSERT NOT r.failed, r.msg::text; wh_f2 := (saved->>'-1')::uuid;
    CALL a_call_json_save_obj(actor, r, ticket_id, jsonb_build_object('-2','P05_MOVE_T1','-8',wh_f1), saved);
    ASSERT NOT r.failed, r.msg::text; t1 := (saved->>'-1')::uuid;
    CALL a_call_json_save_obj(actor, r, ticket_id, jsonb_build_object('-2','P05_MOVE_T2','-8',wh_f1), saved);
    ASSERT NOT r.failed, r.msg::text; t2 := (saved->>'-1')::uuid;
    -- Ensure t1 sorts before t2 in cascade order (UUID v7 monotonic, swap labels if needed).
    IF t1 > t2 THEN
        DECLARE tmp_ref uuid := t1; BEGIN t1 := t2; t2 := tmp_ref; END;
        UPDATE demo_feature_ticket SET description$ = 'P05_MOVE_T1' WHERE ref$ = t1;
        UPDATE demo_feature_ticket SET description$ = 'P05_MOVE_T2' WHERE ref$ = t2;
    END IF;
    DELETE FROM pub05_reassign;
    INSERT INTO pub05_reassign(on_desc, target_ref, new_owner) VALUES ('P05_MOVE_T1', t2, wh_f2);
    TRUNCATE pub05_log; TRUNCATE pub05_audit;
    SELECT * INTO STRICT wh_row FROM demo_warehouse WHERE ref$ = wh_f1;
    r := NULL; r.failed := false;
    CALL a_call_delete_obj(actor, r, wh_row, removed);
    DELETE FROM pub05_reassign;
    ASSERT NOT r.failed AND removed, r.msg::text;
    ASSERT NOT EXISTS (SELECT FROM demo_warehouse WHERE ref$ = wh_f1), 'Old owner A must be deleted';
    ASSERT NOT EXISTS (SELECT FROM demo_feature_ticket WHERE ref$ = t1), 'Unmoved subordinate T1 must be deleted';
    ASSERT EXISTS (SELECT FROM demo_feature_ticket WHERE ref$ = t2 AND owner$ = wh_f2),
        'Reassigned subordinate T2 must survive under owner B';
    ASSERT NOT EXISTS (SELECT FROM pub05_log WHERE entry LIKE 'BD:demo_feature_ticket:P05_MOVE_T2%' OR entry LIKE 'BD:demo_feature_ticket:P05_MOVED_T2%'),
        'BeforeDelete must not run for subordinate moved away before locking';

    -- 10. POST208-15: subordinate BeforeDelete writing back into a master$ register (demo_feat_tariff)
    --     after the initial master-register cleanup must refuse atomically, rolling back the owner,
    --     subordinate, newly written register row, slice_last row, and emitting zero Delete audit notices.
    UPDATE a_type_field_map SET is_master = true WHERE owner_id = tariff_id AND field_name = 'warehouse$';
    r := NULL; r.failed := false;
    CALL a_call_json_save_obj(actor, r, wh_id, '{"-2":"P15_OWNER","-3":"P15OWN"}', saved);
    ASSERT NOT r.failed, r.msg::text; wh_f1 := (saved->>'-1')::uuid;
    CALL a_call_json_save_obj(actor, r, ticket_id, jsonb_build_object('-2','P15_SUB','-8',wh_f1), saved);
    ASSERT NOT r.failed, r.msg::text; t1 := (saved->>'-1')::uuid;
    DELETE FROM pub05_write_tariff;
    INSERT INTO pub05_write_tariff(on_desc, target_wh) VALUES ('P15_SUB', wh_f1);
    TRUNCATE pub05_audit;
    SELECT * INTO STRICT wh_row FROM demo_warehouse WHERE ref$ = wh_f1;
    r := NULL; r.failed := false;
    CALL a_call_delete_obj(actor, r, wh_row, removed);
    DELETE FROM pub05_write_tariff;
    ASSERT r.failed AND NOT removed AND r.msg::text LIKE '%master register dependency%',
        format('Expected atomic refusal when subordinate BeforeDelete wrote master register: %s', r.msg);
    ASSERT EXISTS (SELECT FROM demo_warehouse WHERE ref$ = wh_f1), 'Refused owner must remain';
    ASSERT EXISTS (SELECT FROM demo_feature_ticket WHERE ref$ = t1 AND owner$ = wh_f1), 'Subordinate must remain after rollback';
    ASSERT NOT EXISTS (SELECT FROM demo_feat_tariff WHERE warehouse$ = wh_f1)
       AND NOT EXISTS (SELECT FROM "demo_feat_tariff$slice_last" WHERE warehouse$ = wh_f1),
        'Rolled-back handler write must leave zero register rows and zero slice_last rows';
    ASSERT NOT EXISTS (SELECT FROM pub05_audit WHERE event = '_$Data$_.Delete'),
        'Refused delete must emit zero Delete audit notices';

    -- Disabling the rogue write lets the delete succeed cleanly with zero register/slice rows and 2 Delete audits.
    TRUNCATE pub05_audit;
    r := NULL; r.failed := false;
    CALL a_call_delete_obj(actor, r, wh_row, removed);
    ASSERT NOT r.failed AND removed, r.msg::text;
    ASSERT NOT EXISTS (SELECT FROM demo_warehouse WHERE ref$ = wh_f1)
       AND NOT EXISTS (SELECT FROM demo_feature_ticket WHERE ref$ = t1)
       AND NOT EXISTS (SELECT FROM demo_feat_tariff WHERE warehouse$ = wh_f1)
       AND NOT EXISTS (SELECT FROM "demo_feat_tariff$slice_last" WHERE warehouse$ = wh_f1),
        'Clean delete must remove owner, subordinate, register rows, and slice_last';
    ASSERT (SELECT count(*) = 2 FROM pub05_audit WHERE event = '_$Data$_.Delete'),
        'Clean delete must emit Delete audit notices for owner and subordinate';

    -- 11. POST208-10 & POST208-22: mixed master$ dimensions (md_ref_union with md_catalog + md_enum + md_site,
    --     and sys_any_ref) must accept published md_enum and md_site values without creating a_register_master_guard
    --     rows, still reject unknown types and nonexistent objects/sites/enums, and clean up only the object branch.
    DECLARE
        enum_ref uuid;
        site_app_ref uuid := a_runtime_site_ref(2::smallint);
        site_admin_ref uuid := a_runtime_site_ref(1::smallint);
        enum_id text := (SELECT id FROM a_type_map WHERE type_name = 'demo_payment_kind' AND t_typ = 't');
        site_id text := (SELECT id FROM a_type_map WHERE type_name = 'app_site' AND t_typ = 't');
        any_ref_id text := (SELECT id FROM a_type_map WHERE type_name = 'sys_any_ref');
        mixed_union_id text := '3994';
        mixed_reg_id text := '13994';
        any_reg_id text := '13995';
        missing_wh uuid := a_uuid_v7(right(wh_id, 4)::a_table_id_domain);
        missing_site uuid := a_uuid_v7(right(site_id, 4)::a_table_id_domain);
        bogus_type uuid := a_uuid_v7('ffff'::a_table_id_domain);
        editor_res jsonb;
    BEGIN
        SELECT ref$ INTO STRICT enum_ref FROM demo_payment_kind WHERE predefined_name$ = 'supplier_payment$';
        EXECUTE format('CREATE DOMAIN p10_mixed_ref AS uuid CHECK (VALUE::text ~ ''(%s|%s|%s)$'')', right(wh_id, 4), right(enum_id, 4), right(site_id, 4));
        INSERT INTO a_type_map(id, t_typ, typ, type_name, pg_object_kind, sites, reference_type_ids, before_write, on_write, before_delete, on_delete)
        VALUES (mixed_union_id, 'u', 'md_ref_union', 'p10_mixed_ref', 'domain', ARRAY[actor.site], ARRAY[wh_id, enum_id, site_id], '{}', '{}', '{}', '{}');

        CREATE TABLE p10_mixed_reg (owner$ p10_mixed_ref NOT NULL, label$ sys_string100 NOT NULL, PRIMARY KEY (owner$));
        ALTER TABLE p10_mixed_reg ENABLE ROW LEVEL SECURITY;
        CREATE POLICY p10_mixed_reg_all ON p10_mixed_reg FOR ALL TO r1_runtime USING (true) WITH CHECK (true);
        GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE p10_mixed_reg TO r1_runtime;
        INSERT INTO a_type_map(id, t_typ, typ, type_name, sites, class_oid, pg_object_kind, before_write, on_write, before_delete, on_delete)
        VALUES (mixed_reg_id, 't', 'md_independent_info_register', 'p10_mixed_reg', ARRAY[actor.site], 'p10_mixed_reg'::regclass, 'table', '{}', '{}', '{}', '{}');
        INSERT INTO a_type_field_map(owner_id, owner_t_typ, owner_name, owner_typ, pg_object_kind, class_oid, field_id, field_name, field_typ, attnum, field_type_id, field_type_name, field_type_t_typ, field_type_typ, included_in_representation, indexing, is_master)
        SELECT mixed_reg_id, 't'::a_t_typ, 'p10_mixed_reg', 'md_independent_info_register', 'table', 'p10_mixed_reg'::regclass,
            v.fid, v.fname, v.ftyp::a_attr_typ, a.attnum, v.tid, v.tname, v.ttyp, v.mtyp, false, 'Auto', v.master
        FROM (VALUES
            ('1', 'owner$', 'd', mixed_union_id, 'p10_mixed_ref', 'u'::a_t_typ, 'md_ref_union'::a_type_typ, true),
            ('2', 'label$', 'r', (SELECT id FROM a_type_map WHERE type_name = 'sys_string100'), 'sys_string100', 'd'::a_t_typ, 'md_string'::a_type_typ, false)
        ) v(fid, fname, ftyp, tid, tname, ttyp, mtyp, master)
        JOIN pg_attribute a ON a.attrelid = 'p10_mixed_reg'::regclass AND a.attname = v.fname;

        CREATE TABLE p10_any_reg (owner$ sys_any_ref NOT NULL, label$ sys_string100 NOT NULL, PRIMARY KEY (owner$));
        ALTER TABLE p10_any_reg ENABLE ROW LEVEL SECURITY;
        CREATE POLICY p10_any_reg_all ON p10_any_reg FOR ALL TO r1_runtime USING (true) WITH CHECK (true);
        GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE p10_any_reg TO r1_runtime;
        INSERT INTO a_type_map(id, t_typ, typ, type_name, sites, class_oid, pg_object_kind, before_write, on_write, before_delete, on_delete)
        VALUES (any_reg_id, 't', 'md_independent_info_register', 'p10_any_reg', ARRAY[actor.site], 'p10_any_reg'::regclass, 'table', '{}', '{}', '{}', '{}');
        INSERT INTO a_type_field_map(owner_id, owner_t_typ, owner_name, owner_typ, pg_object_kind, class_oid, field_id, field_name, field_typ, attnum, field_type_id, field_type_name, field_type_t_typ, field_type_typ, included_in_representation, indexing, is_master)
        SELECT any_reg_id, 't'::a_t_typ, 'p10_any_reg', 'md_independent_info_register', 'table', 'p10_any_reg'::regclass,
            v.fid, v.fname, v.ftyp::a_attr_typ, a.attnum, v.tid, v.tname, v.ttyp, v.mtyp, false, 'Auto', v.master
        FROM (VALUES
            ('1', 'owner$', 'd', any_ref_id, 'sys_any_ref', 'u'::a_t_typ, 'md_ref_union'::a_type_typ, true),
            ('2', 'label$', 'r', (SELECT id FROM a_type_map WHERE type_name = 'sys_string100'), 'sys_string100', 'd'::a_t_typ, 'md_string'::a_type_typ, false)
        ) v(fid, fname, ftyp, tid, tname, ttyp, mtyp, master)
        JOIN pg_attribute a ON a.attrelid = 'p10_any_reg'::regclass AND a.attname = v.fname;

        r := NULL; r.failed := false;
        CALL a_call_json_save_obj(actor, r, wh_id, '{"-2":"P10_WH","-3":"P10WH"}', saved);
        ASSERT NOT r.failed, r.msg::text; wh_f1 := (saved->>'-1')::uuid;

        -- Mixed md_ref_union: batch write accepts enum + site + existing catalog, creates guard ONLY for catalog.
        r := NULL; r.failed := false;
        CALL a_call_json_info_register(actor, r, mixed_reg_id, 'write',
            jsonb_build_array(
                jsonb_build_object('1', enum_ref, '2', 'enum-batch'),
                jsonb_build_object('1', site_app_ref, '2', 'site-batch'),
                jsonb_build_object('1', wh_f1, '2', 'wh-batch')
            ), '{}'::jsonb, saved);
        ASSERT NOT r.failed, format('Mixed md_ref_union batch write failed: %s', r.msg);
        ASSERT NOT EXISTS (SELECT FROM a_register_master_guard WHERE register_id = mixed_reg_id AND master_ref IN (enum_ref, site_app_ref)),
            'Enum and site master refs must not create a_register_master_guard rows';
        ASSERT EXISTS (SELECT FROM a_register_master_guard WHERE register_id = mixed_reg_id AND master_ref = wh_f1),
            'Catalog master ref must create a_register_master_guard row';

        -- Mixed md_ref_union: editor create/update on enum and site rows work; missing catalog/site fail cleanly.
        r := NULL; r.failed := false;
        CALL a_call_json_info_register_editor(actor, r, mixed_reg_id, 'load', jsonb_build_object('1', enum_ref), NULL, NULL, editor_res);
        ASSERT NOT r.failed, r.msg::text;
        CALL a_call_json_info_register_editor(actor, r, mixed_reg_id, 'update',
            jsonb_build_object('1', enum_ref), editor_res -> 'expected', jsonb_build_object('2', 'enum-edited'), saved);
        ASSERT NOT r.failed, format('Mixed md_ref_union editor update on enum failed: %s', r.msg);
        r := NULL; r.failed := false;
        CALL a_call_json_info_register_editor(actor, r, mixed_reg_id, 'load', jsonb_build_object('1', site_app_ref), NULL, NULL, editor_res);
        ASSERT NOT r.failed, r.msg::text;
        CALL a_call_json_info_register_editor(actor, r, mixed_reg_id, 'update',
            jsonb_build_object('1', site_app_ref), editor_res -> 'expected', jsonb_build_object('2', 'site-edited'), saved);
        ASSERT NOT r.failed, format('Mixed md_ref_union editor update on site failed: %s', r.msg);
        r := NULL; r.failed := false;
        CALL a_call_json_info_register_editor(actor, r, mixed_reg_id, 'create',
            jsonb_build_object('1', site_admin_ref), NULL, jsonb_build_object('1', site_admin_ref, '2', 'site-admin'), saved);
        ASSERT NOT r.failed, format('Mixed md_ref_union editor create on site failed: %s', r.msg);
        ASSERT NOT EXISTS (SELECT FROM a_register_master_guard WHERE register_id = mixed_reg_id AND master_ref = site_admin_ref),
            'Editor site master ref must not create a_register_master_guard rows';
        r := NULL; r.failed := false;
        CALL a_call_json_info_register(actor, r, mixed_reg_id, 'write',
            jsonb_build_array(jsonb_build_object('1', missing_wh, '2', 'missing')), '{}'::jsonb, saved);
        ASSERT r.failed AND r.msg::text LIKE '%Master object does not exist%', format('Missing catalog must fail: %s', r.msg);
        r := NULL; r.failed := false;
        CALL a_call_json_info_register(actor, r, mixed_reg_id, 'write',
            jsonb_build_array(jsonb_build_object('1', missing_site, '2', 'missing-site')), '{}'::jsonb, saved);
        ASSERT r.failed AND r.msg::text LIKE '%Master object does not exist%', format('Missing site must fail: %s', r.msg);

        -- sys_any_ref: editor create/update and batch write for enum, site, and catalog; missing refs rejected.
        r := NULL; r.failed := false;
        CALL a_call_json_info_register_editor(actor, r, any_reg_id, 'create',
            jsonb_build_object('1', enum_ref), NULL, jsonb_build_object('1', enum_ref, '2', 'any-enum'), saved);
        ASSERT NOT r.failed, format('sys_any_ref editor create on enum failed: %s', r.msg);
        r := NULL; r.failed := false;
        CALL a_call_json_info_register_editor(actor, r, any_reg_id, 'create',
            jsonb_build_object('1', site_app_ref), NULL, jsonb_build_object('1', site_app_ref, '2', 'any-site'), saved);
        ASSERT NOT r.failed, format('sys_any_ref editor create on site failed: %s', r.msg);
        r := NULL; r.failed := false;
        CALL a_call_json_info_register(actor, r, any_reg_id, 'write',
            jsonb_build_array(
                jsonb_build_object('1', site_admin_ref, '2', 'any-site-batch'),
                jsonb_build_object('1', wh_f1, '2', 'any-wh')
            ), '{}'::jsonb, saved);
        ASSERT NOT r.failed, format('sys_any_ref batch write on site + catalog failed: %s', r.msg);
        ASSERT NOT EXISTS (SELECT FROM a_register_master_guard WHERE register_id = any_reg_id AND master_ref IN (enum_ref, site_app_ref, site_admin_ref)),
            'sys_any_ref enum and site must not create a_register_master_guard rows';
        r := NULL; r.failed := false;
        CALL a_call_json_info_register(actor, r, any_reg_id, 'write',
            jsonb_build_array(jsonb_build_object('1', missing_wh, '2', 'missing')), '{}'::jsonb, saved);
        ASSERT r.failed AND r.msg::text LIKE '%Master object does not exist%', format('sys_any_ref missing catalog must fail: %s', r.msg);
        r := NULL; r.failed := false;
        CALL a_call_json_info_register(actor, r, any_reg_id, 'write',
            jsonb_build_array(jsonb_build_object('1', missing_site, '2', 'missing-site')), '{}'::jsonb, saved);
        ASSERT r.failed AND r.msg::text LIKE '%Master object does not exist%', format('sys_any_ref missing site must fail: %s', r.msg);
        -- Direct call to a_lock_independent_master_refs with an unpublished type suffix must still fail cleanly.
        CREATE TEMP TABLE p10_bogus(owner$ uuid) ON COMMIT DROP;
        INSERT INTO p10_bogus VALUES (bogus_type);
        BEGIN
            CALL a_lock_independent_master_refs(any_reg_id, ARRAY[ROW(bogus_type)::pg_temp.p10_bogus], false);
            RAISE EXCEPTION 'Unknown master type must not be masked';
        EXCEPTION WHEN raise_exception THEN
            IF SQLERRM NOT LIKE '%Master object type is unavailable%' THEN RAISE; END IF;
        END;

        -- Deleting the catalog clears ONLY its rows from both mixed registers while keeping enum and site rows intact.
        SELECT * INTO STRICT wh_row FROM demo_warehouse WHERE ref$ = wh_f1;
        r := NULL; r.failed := false;
        CALL a_call_delete_obj(actor, r, wh_row, removed);
        ASSERT NOT r.failed AND removed, r.msg::text;
        ASSERT NOT EXISTS (SELECT FROM p10_mixed_reg WHERE owner$ = wh_f1)
           AND EXISTS (SELECT FROM p10_mixed_reg WHERE owner$ = enum_ref AND label$ = 'enum-edited')
           AND EXISTS (SELECT FROM p10_mixed_reg WHERE owner$ = site_app_ref AND label$ = 'site-edited')
           AND EXISTS (SELECT FROM p10_mixed_reg WHERE owner$ = site_admin_ref AND label$ = 'site-admin')
           AND NOT EXISTS (SELECT FROM p10_any_reg WHERE owner$ = wh_f1)
           AND EXISTS (SELECT FROM p10_any_reg WHERE owner$ = enum_ref AND label$ = 'any-enum')
           AND EXISTS (SELECT FROM p10_any_reg WHERE owner$ = site_app_ref AND label$ = 'any-site')
           AND EXISTS (SELECT FROM p10_any_reg WHERE owner$ = site_admin_ref AND label$ = 'any-site-batch'),
            'Deleting catalog owner must clear object branch rows while preserving enum and site branch rows';
    END;

    -- 12. POST208-17: cascade must reject and atomically roll back if a subordinate BeforeDelete
    --     creates a new hierarchical child (parent$) OR a new subordinate of an already-traversed
    --     catalog (lower tm.id) referencing the still-present owner/parent.
    DECLARE
        late_sub_id text := '13999';
        late_ref_id text := '3999';
        late_row_ref uuid;
        wh_ref_type_id text := (SELECT field_type_id FROM a_type_field_map WHERE owner_name = 'demo_feature_ticket' AND field_name = 'owner$');
        wh_ref_type_name text := (SELECT field_type_name FROM a_type_field_map WHERE owner_name = 'demo_feature_ticket' AND field_name = 'owner$');
        ver_type_id text := (SELECT field_type_id FROM a_type_field_map WHERE owner_name = 'demo_feature_ticket' AND field_name = 'version$');
        ver_type_name text := (SELECT field_type_name FROM a_type_field_map WHERE owner_name = 'demo_feature_ticket' AND field_name = 'version$');
        str100_id text := (SELECT id FROM a_type_map WHERE type_name = 'sys_string100');
    BEGIN
        -- 12a. Scenario 1: subordinate demo_feature_ticket BeforeDelete creates a child demo_warehouse under deleting folder.
        r := NULL; r.failed := false;
        CALL a_call_json_save_obj(actor, r, wh_id, '{"-2":"P17_GRP","-7":true}', saved);
        ASSERT NOT r.failed, r.msg::text; wh_f1 := (saved->>'-1')::uuid;
        CALL a_call_json_save_obj(actor, r, ticket_id, jsonb_build_object('-2','P17_TK1','-8',wh_f1), saved);
        ASSERT NOT r.failed, r.msg::text; t1 := (saved->>'-1')::uuid;
        DELETE FROM pub05_spawn_child;
        INSERT INTO pub05_spawn_child(on_desc, parent_wh) VALUES ('P17_TK1', wh_f1);
        TRUNCATE pub05_audit;
        SELECT * INTO STRICT wh_row FROM demo_warehouse WHERE ref$ = wh_f1;
        r := NULL; r.failed := false;
        CALL a_call_delete_obj(actor, r, wh_row, removed);
        DELETE FROM pub05_spawn_child;
        ASSERT r.failed AND NOT removed AND r.msg::text LIKE '%hierarchical child dependency%',
            format('Expected atomic refusal when subordinate BeforeDelete spawned parent$ child: %s', r.msg);
        ASSERT EXISTS (SELECT FROM demo_warehouse WHERE ref$ = wh_f1)
           AND EXISTS (SELECT FROM demo_feature_ticket WHERE ref$ = t1 AND owner$ = wh_f1)
           AND NOT EXISTS (SELECT FROM demo_warehouse WHERE parent$ = wh_f1),
            'Rolled-back delete must preserve folder + ticket and leave zero spawned children';
        ASSERT NOT EXISTS (SELECT FROM pub05_audit WHERE event = '_$Data$_.Delete'),
            'Refused folder delete must emit zero Delete audit notices';

        -- Clean success branch for Scenario 1
        TRUNCATE pub05_audit;
        r := NULL; r.failed := false;
        CALL a_call_delete_obj(actor, r, wh_row, removed);
        ASSERT NOT r.failed AND removed, r.msg::text;
        ASSERT NOT EXISTS (SELECT FROM demo_warehouse WHERE ref$ = wh_f1 OR parent$ = wh_f1)
           AND NOT EXISTS (SELECT FROM demo_feature_ticket WHERE ref$ = t1),
            'Clean folder delete must remove folder and ticket';
        ASSERT (SELECT count(*) = 2 FROM pub05_audit WHERE event = '_$Data$_.Delete'),
            'Clean folder delete must emit 2 Delete audit notices';

        -- 12b. Scenario 2: subordinate catalog with higher tm.id (13999 > demo_feature_ticket) creates a new
        --      demo_feature_ticket on the deleting demo_warehouse after demo_feature_ticket was already traversed.
        CREATE DOMAIN "p17_late_sub$_ref" AS uuid CHECK (VALUE::text ~ '3999$');
        INSERT INTO a_type_map(id, t_typ, typ, type_name, pg_object_kind, sites, reference_type_ids, before_write, on_write, before_delete, on_delete)
        VALUES (late_ref_id, 'f', 'md_catalog', 'p17_late_sub$_ref', 'domain', ARRAY[actor.site], ARRAY[late_sub_id], '{}', '{}', '{}', '{}');
        EXECUTE format(
            'CREATE TABLE p17_late_sub ("ref$" "p17_late_sub$_ref" PRIMARY KEY, "version$" %I NOT NULL DEFAULT 0, "description$" sys_string100 NOT NULL DEFAULT '''', "owner$" %I NOT NULL)',
            ver_type_name, wh_ref_type_name);
        CREATE FUNCTION presentation(r p17_late_sub) RETURNS text LANGUAGE sql IMMUTABLE AS $p$ SELECT r."description$"::text $p$;
        INSERT INTO a_type_map(id, t_typ, typ, type_name, sites, class_oid, pg_object_kind, before_write, on_write, before_delete, on_delete)
        VALUES (late_sub_id, 't', 'md_catalog', 'p17_late_sub', ARRAY[actor.site], 'p17_late_sub'::regclass, 'table',
                '{}', '{}', ARRAY['event_pub05_before_delete'], ARRAY['event_pub05_on_delete']);
        INSERT INTO a_type_field_map(owner_id, owner_t_typ, owner_name, owner_typ, pg_object_kind, class_oid, field_id, field_name, field_typ, attnum, field_type_id, field_type_name, field_type_t_typ, field_type_typ, included_in_representation, indexing)
        SELECT late_sub_id, 't'::a_t_typ, 'p17_late_sub', 'md_catalog', 'table', 'p17_late_sub'::regclass,
            v.fid, v.fname, 's'::a_attr_typ, a.attnum, v.tid, v.tname, v.ttyp, v.mtyp, v.fname = 'description$', 'Auto'
        FROM (VALUES
            ('-1', 'ref$', late_ref_id, 'p17_late_sub$_ref', 'f'::a_t_typ, 'md_catalog'::a_type_typ),
            ('-16', 'version$', ver_type_id, ver_type_name, 'd'::a_t_typ, 'md_number'::a_type_typ),
            ('-2', 'description$', str100_id, 'sys_string100', 'd'::a_t_typ, 'md_string'::a_type_typ),
            ('-8', 'owner$', wh_ref_type_id, wh_ref_type_name, 'f'::a_t_typ, 'md_catalog'::a_type_typ)
        ) v(fid, fname, tid, tname, ttyp, mtyp)
        JOIN pg_attribute a ON a.attrelid = 'p17_late_sub'::regclass AND a.attname = v.fname;

        r := NULL; r.failed := false;
        CALL a_call_json_save_obj(actor, r, wh_id, '{"-2":"P17_OWN2","-3":"P17O2"}', saved);
        ASSERT NOT r.failed, r.msg::text; wh_f2 := (saved->>'-1')::uuid;
        CALL a_call_json_save_obj(actor, r, late_sub_id, jsonb_build_object('-2','P17_LATE','-8',wh_f2), saved);
        ASSERT NOT r.failed, r.msg::text; late_row_ref := (saved->>'-1')::uuid;
        DELETE FROM pub05_spawn_ticket;
        INSERT INTO pub05_spawn_ticket(on_desc, owner_wh) VALUES ('P17_LATE', wh_f2);
        TRUNCATE pub05_audit;
        SELECT * INTO STRICT wh_row FROM demo_warehouse WHERE ref$ = wh_f2;
        r := NULL; r.failed := false;
        CALL a_call_delete_obj(actor, r, wh_row, removed);
        DELETE FROM pub05_spawn_ticket;
        ASSERT r.failed AND NOT removed AND r.msg::text LIKE '%subordinate object dependency%',
            format('Expected atomic refusal when late subordinate BeforeDelete spawned earlier subordinate: %s', r.msg);
        ASSERT EXISTS (SELECT FROM demo_warehouse WHERE ref$ = wh_f2)
           AND EXISTS (SELECT FROM p17_late_sub WHERE ref$ = late_row_ref AND owner$ = wh_f2)
           AND NOT EXISTS (SELECT FROM demo_feature_ticket WHERE owner$ = wh_f2),
            'Rolled-back delete must preserve owner + late subordinate and leave zero spawned tickets';
        ASSERT NOT EXISTS (SELECT FROM pub05_audit WHERE event = '_$Data$_.Delete'),
            'Refused owner delete must emit zero Delete audit notices';

        -- Clean success branch for Scenario 2
        TRUNCATE pub05_audit;
        r := NULL; r.failed := false;
        CALL a_call_delete_obj(actor, r, wh_row, removed);
        ASSERT NOT r.failed AND removed, r.msg::text;
        ASSERT NOT EXISTS (SELECT FROM demo_warehouse WHERE ref$ = wh_f2)
           AND NOT EXISTS (SELECT FROM p17_late_sub WHERE ref$ = late_row_ref)
           AND NOT EXISTS (SELECT FROM demo_feature_ticket WHERE owner$ = wh_f2),
            'Clean owner delete must remove owner and late subordinate';
        ASSERT (SELECT count(*) = 2 FROM pub05_audit WHERE event = '_$Data$_.Delete'),
            'Clean owner delete must emit 2 Delete audit notices';
    END;

    -- 13. POST208-18 & POST208-21: catalog owner$ referencing md_enum or md_site (direct Ref<demo_stock_kind>,
    --     direct Ref<app_site>, and mixed md_ref_union p10_mixed_ref of demo_warehouse + demo_stock_kind + app_site)
    --     must allow real published enum/site values on create & owner transfer without writing a_owner_membership,
    --     while still rejecting nonexistent enum/site/catalog UUIDs and cascading deletable objects.
    DECLARE
        enum_sub_id text := '1399a';
        enum_sub_ref_id text := '399a';
        union_sub_id text := '1399b';
        union_sub_ref_id text := '399b';
        site_sub_id text := '1399c';
        site_sub_ref_id text := '399c';
        enum_ref_type_id text := (SELECT id FROM a_type_map WHERE type_name = 'demo_payment_kind$_ref');
        enum_type_id text := (SELECT id FROM a_type_map WHERE type_name = 'demo_payment_kind' AND t_typ = 't');
        site_ref_type_id text := (SELECT id FROM a_type_map WHERE type_name = 'app_site$_ref');
        site_type_id text := (SELECT id FROM a_type_map WHERE type_name = 'app_site' AND t_typ = 't');
        ver_type_id text := (SELECT field_type_id FROM a_type_field_map WHERE owner_name = 'demo_feature_ticket' AND field_name = 'version$');
        ver_type_name text := (SELECT field_type_name FROM a_type_field_map WHERE owner_name = 'demo_feature_ticket' AND field_name = 'version$');
        str100_id text := (SELECT id FROM a_type_map WHERE type_name = 'sys_string100');
        transfer_ref uuid;
        receipt_ref uuid;
        site_app_ref uuid := a_runtime_site_ref(2::smallint);
        site_admin_ref uuid := a_runtime_site_ref(1::smallint);
        missing_enum uuid := a_uuid_v7(right(enum_type_id, 4)::a_table_id_domain);
        missing_site uuid := a_uuid_v7(right(site_type_id, 4)::a_table_id_domain);
        missing_wh uuid := a_uuid_v7(right(wh_id, 4)::a_table_id_domain);
        e_sub_ref uuid;
        s_sub_ref uuid;
        u_sub_ref uuid;
        u_ver bigint;
    BEGIN
        SELECT ref$ INTO STRICT transfer_ref FROM demo_payment_kind WHERE predefined_name$ = 'supplier_payment$';
        SELECT ref$ INTO STRICT receipt_ref FROM demo_payment_kind WHERE predefined_name$ = 'customer_payment$';

        CREATE DOMAIN "p18_enum_sub$_ref" AS uuid CHECK (VALUE::text ~ '399a$');
        INSERT INTO a_type_map(id, t_typ, typ, type_name, pg_object_kind, sites, reference_type_ids, before_write, on_write, before_delete, on_delete)
        VALUES (enum_sub_ref_id, 'f', 'md_catalog', 'p18_enum_sub$_ref', 'domain', ARRAY[actor.site], ARRAY[enum_sub_id], '{}', '{}', '{}', '{}');
        EXECUTE format(
            'CREATE TABLE p18_enum_sub ("ref$" "p18_enum_sub$_ref" PRIMARY KEY, "version$" %I NOT NULL DEFAULT 0, "description$" sys_string100 NOT NULL DEFAULT '''', "owner$" "demo_payment_kind$_ref" NOT NULL)',
            ver_type_name);
        CREATE FUNCTION presentation(r p18_enum_sub) RETURNS text LANGUAGE sql IMMUTABLE AS $p$ SELECT r."description$"::text $p$;
        INSERT INTO a_type_map(id, t_typ, typ, type_name, sites, class_oid, pg_object_kind, before_write, on_write, before_delete, on_delete)
        VALUES (enum_sub_id, 't', 'md_catalog', 'p18_enum_sub', ARRAY[actor.site], 'p18_enum_sub'::regclass, 'table',
                '{}', '{}', ARRAY['event_pub05_before_delete'], ARRAY['event_pub05_on_delete']);
        INSERT INTO a_type_field_map(owner_id, owner_t_typ, owner_name, owner_typ, pg_object_kind, class_oid, field_id, field_name, field_typ, attnum, field_type_id, field_type_name, field_type_t_typ, field_type_typ, included_in_representation, indexing)
        SELECT enum_sub_id, 't'::a_t_typ, 'p18_enum_sub', 'md_catalog', 'table', 'p18_enum_sub'::regclass,
            v.fid, v.fname, 's'::a_attr_typ, a.attnum, v.tid, v.tname, v.ttyp, v.mtyp, v.fname = 'description$', 'Auto'
        FROM (VALUES
            ('-1', 'ref$', enum_sub_ref_id, 'p18_enum_sub$_ref', 'f'::a_t_typ, 'md_catalog'::a_type_typ),
            ('-16', 'version$', ver_type_id, ver_type_name, 'd'::a_t_typ, 'md_number'::a_type_typ),
            ('-2', 'description$', str100_id, 'sys_string100', 'd'::a_t_typ, 'md_string'::a_type_typ),
            ('-8', 'owner$', enum_ref_type_id, 'demo_payment_kind$_ref', 'f'::a_t_typ, 'md_enum'::a_type_typ)
        ) v(fid, fname, tid, tname, ttyp, mtyp)
        JOIN pg_attribute a ON a.attrelid = 'p18_enum_sub'::regclass AND a.attname = v.fname;

        CREATE DOMAIN "p21_site_sub$_ref" AS uuid CHECK (VALUE::text ~ '399c$');
        INSERT INTO a_type_map(id, t_typ, typ, type_name, pg_object_kind, sites, reference_type_ids, before_write, on_write, before_delete, on_delete)
        VALUES (site_sub_ref_id, 'f', 'md_catalog', 'p21_site_sub$_ref', 'domain', ARRAY[actor.site], ARRAY[site_sub_id], '{}', '{}', '{}', '{}');
        EXECUTE format(
            'CREATE TABLE p21_site_sub ("ref$" "p21_site_sub$_ref" PRIMARY KEY, "version$" %I NOT NULL DEFAULT 0, "description$" sys_string100 NOT NULL DEFAULT '''', "owner$" "app_site$_ref" NOT NULL)',
            ver_type_name);
        CREATE FUNCTION presentation(r p21_site_sub) RETURNS text LANGUAGE sql IMMUTABLE AS $p$ SELECT r."description$"::text $p$;
        INSERT INTO a_type_map(id, t_typ, typ, type_name, sites, class_oid, pg_object_kind, before_write, on_write, before_delete, on_delete)
        VALUES (site_sub_id, 't', 'md_catalog', 'p21_site_sub', ARRAY[actor.site], 'p21_site_sub'::regclass, 'table',
                '{}', '{}', ARRAY['event_pub05_before_delete'], ARRAY['event_pub05_on_delete']);
        INSERT INTO a_type_field_map(owner_id, owner_t_typ, owner_name, owner_typ, pg_object_kind, class_oid, field_id, field_name, field_typ, attnum, field_type_id, field_type_name, field_type_t_typ, field_type_typ, included_in_representation, indexing)
        SELECT site_sub_id, 't'::a_t_typ, 'p21_site_sub', 'md_catalog', 'table', 'p21_site_sub'::regclass,
            v.fid, v.fname, 's'::a_attr_typ, a.attnum, v.tid, v.tname, v.ttyp, v.mtyp, v.fname = 'description$', 'Auto'
        FROM (VALUES
            ('-1', 'ref$', site_sub_ref_id, 'p21_site_sub$_ref', 'f'::a_t_typ, 'md_catalog'::a_type_typ),
            ('-16', 'version$', ver_type_id, ver_type_name, 'd'::a_t_typ, 'md_number'::a_type_typ),
            ('-2', 'description$', str100_id, 'sys_string100', 'd'::a_t_typ, 'md_string'::a_type_typ),
            ('-8', 'owner$', site_ref_type_id, 'app_site$_ref', 'f'::a_t_typ, 'md_site'::a_type_typ)
        ) v(fid, fname, tid, tname, ttyp, mtyp)
        JOIN pg_attribute a ON a.attrelid = 'p21_site_sub'::regclass AND a.attname = v.fname;

        CREATE DOMAIN "p18_union_sub$_ref" AS uuid CHECK (VALUE::text ~ '399b$');
        INSERT INTO a_type_map(id, t_typ, typ, type_name, pg_object_kind, sites, reference_type_ids, before_write, on_write, before_delete, on_delete)
        VALUES (union_sub_ref_id, 'f', 'md_catalog', 'p18_union_sub$_ref', 'domain', ARRAY[actor.site], ARRAY[union_sub_id], '{}', '{}', '{}', '{}');
        EXECUTE format(
            'CREATE TABLE p18_union_sub ("ref$" "p18_union_sub$_ref" PRIMARY KEY, "version$" %I NOT NULL DEFAULT 0, "description$" sys_string100 NOT NULL DEFAULT '''', "owner$" p10_mixed_ref NOT NULL)',
            ver_type_name);
        CREATE FUNCTION presentation(r p18_union_sub) RETURNS text LANGUAGE sql IMMUTABLE AS $p$ SELECT r."description$"::text $p$;
        INSERT INTO a_type_map(id, t_typ, typ, type_name, sites, class_oid, pg_object_kind, before_write, on_write, before_delete, on_delete)
        VALUES (union_sub_id, 't', 'md_catalog', 'p18_union_sub', ARRAY[actor.site], 'p18_union_sub'::regclass, 'table',
                '{}', '{}', ARRAY['event_pub05_before_delete'], ARRAY['event_pub05_on_delete']);
        INSERT INTO a_type_field_map(owner_id, owner_t_typ, owner_name, owner_typ, pg_object_kind, class_oid, field_id, field_name, field_typ, attnum, field_type_id, field_type_name, field_type_t_typ, field_type_typ, included_in_representation, indexing)
        SELECT union_sub_id, 't'::a_t_typ, 'p18_union_sub', 'md_catalog', 'table', 'p18_union_sub'::regclass,
            v.fid, v.fname, 's'::a_attr_typ, a.attnum, v.tid, v.tname, v.ttyp, v.mtyp, v.fname = 'description$', 'Auto'
        FROM (VALUES
            ('-1', 'ref$', union_sub_ref_id, 'p18_union_sub$_ref', 'f'::a_t_typ, 'md_catalog'::a_type_typ),
            ('-16', 'version$', ver_type_id, ver_type_name, 'd'::a_t_typ, 'md_number'::a_type_typ),
            ('-2', 'description$', str100_id, 'sys_string100', 'd'::a_t_typ, 'md_string'::a_type_typ),
            ('-8', 'owner$', '3994', 'p10_mixed_ref', 'u'::a_t_typ, 'md_ref_union'::a_type_typ)
        ) v(fid, fname, tid, tname, ttyp, mtyp)
        JOIN pg_attribute a ON a.attrelid = 'p18_union_sub'::regclass AND a.attname = v.fname;

        -- Direct enum owner: create with transfer$, update to receipt$, reject nonexistent enum UUID.
        r := NULL; r.failed := false;
        CALL a_call_json_save_obj(actor, r, enum_sub_id, jsonb_build_object('-2','P18_E1','-8',transfer_ref), saved);
        ASSERT NOT r.failed, format('Direct enum owner create failed: %s', r.msg);
        e_sub_ref := (saved->>'-1')::uuid;
        ASSERT NOT EXISTS (SELECT FROM a_owner_membership WHERE owner = transfer_ref),
            'Enum owner must not create a_owner_membership rows';
        CALL a_call_json_save_obj(actor, r, enum_sub_id, jsonb_build_object('-1',e_sub_ref,'-16',0,'-2','P18_E1_MOVED','-8',receipt_ref), saved);
        ASSERT NOT r.failed AND EXISTS (SELECT FROM p18_enum_sub WHERE ref$ = e_sub_ref AND owner$ = receipt_ref),
            format('Direct enum owner change failed: %s', r.msg);
        r := NULL; r.failed := false;
        CALL a_call_json_save_obj(actor, r, enum_sub_id, jsonb_build_object('-2','P18_E_BAD','-8',missing_enum), saved);
        ASSERT r.failed AND r.msg::text LIKE '%Owner object does not exist%',
            format('Nonexistent enum owner must fail: %s', r.msg);

        -- Direct site owner (POST208-21): create with app$, update to admin$, reject nonexistent site UUID.
        r := NULL; r.failed := false;
        CALL a_call_json_save_obj(actor, r, site_sub_id, jsonb_build_object('-2','P21_S1','-8',site_app_ref), saved);
        ASSERT NOT r.failed, format('Direct site owner create failed: %s', r.msg);
        s_sub_ref := (saved->>'-1')::uuid;
        ASSERT NOT EXISTS (SELECT FROM a_owner_membership WHERE owner = site_app_ref),
            'Site owner must not create a_owner_membership rows';
        CALL a_call_json_save_obj(actor, r, site_sub_id, jsonb_build_object('-1',s_sub_ref,'-16',0,'-2','P21_S1_MOVED','-8',site_admin_ref), saved);
        ASSERT NOT r.failed AND EXISTS (SELECT FROM p21_site_sub WHERE ref$ = s_sub_ref AND owner$ = site_admin_ref),
            format('Direct site owner change failed: %s', r.msg);
        ASSERT NOT EXISTS (SELECT FROM a_owner_membership WHERE owner = site_admin_ref),
            'Updated site owner must not create a_owner_membership rows';
        r := NULL; r.failed := false;
        CALL a_call_json_save_obj(actor, r, site_sub_id, jsonb_build_object('-2','P21_S_BAD','-8',missing_site), saved);
        ASSERT r.failed AND r.msg::text LIKE '%Owner object does not exist%',
            format('Nonexistent site owner must fail: %s', r.msg);

        -- Mixed union owner (demo_warehouse + demo_stock_kind + app_site): create with enum/site/warehouse,
        -- transfer warehouse -> enum and warehouse -> site, transfer enum/site -> warehouse, and reject missing UUIDs.
        r := NULL; r.failed := false;
        CALL a_call_json_save_obj(actor, r, wh_id, '{"-2":"P18_WH1","-3":"P18W1"}', saved);
        ASSERT NOT r.failed, r.msg::text; wh_f1 := (saved->>'-1')::uuid;
        CALL a_call_json_save_obj(actor, r, wh_id, '{"-2":"P18_WH2","-3":"P18W2"}', saved);
        ASSERT NOT r.failed, r.msg::text; wh_f2 := (saved->>'-1')::uuid;

        CALL a_call_json_save_obj(actor, r, union_sub_id, jsonb_build_object('-2','P18_U_ENUM','-8',transfer_ref), saved);
        ASSERT NOT r.failed, format('Union enum owner create failed: %s', r.msg);
        CALL a_call_json_save_obj(actor, r, union_sub_id, jsonb_build_object('-2','P21_U_SITE','-8',site_app_ref), saved);
        ASSERT NOT r.failed, format('Union site owner create failed: %s', r.msg);
        ASSERT NOT EXISTS (SELECT FROM a_owner_membership WHERE owner IN (transfer_ref, site_app_ref)),
            'Union enum and site owners must not create a_owner_membership rows';

        CALL a_call_json_save_obj(actor, r, union_sub_id, jsonb_build_object('-2','P18_U_WH','-8',wh_f1), saved);
        ASSERT NOT r.failed, format('Union warehouse owner create failed: %s', r.msg);
        u_sub_ref := (saved->>'-1')::uuid; u_ver := (saved->>'-16')::bigint;
        ASSERT EXISTS (SELECT FROM a_owner_membership WHERE owner = wh_f1),
            'Union warehouse owner must record a_owner_membership';

        -- Transfer warehouse -> site, then delete wh_f1: subordinate must survive under site_app_ref.
        CALL a_call_json_save_obj(actor, r, union_sub_id, jsonb_build_object('-1',u_sub_ref,'-16',u_ver,'-2','P21_U_TO_SITE','-8',site_app_ref), saved);
        ASSERT NOT r.failed, format('Union transfer warehouse -> site failed: %s', r.msg);
        u_ver := (saved->>'-16')::bigint;
        SELECT * INTO STRICT wh_row FROM demo_warehouse WHERE ref$ = wh_f1;
        CALL a_call_delete_obj(actor, r, wh_row, removed);
        ASSERT NOT r.failed AND removed
           AND EXISTS (SELECT FROM p18_union_sub WHERE ref$ = u_sub_ref AND owner$ = site_app_ref),
            'Subordinate moved from warehouse to site must survive old warehouse deletion';

        -- Transfer site -> enum -> wh_f2, then delete wh_f2: subordinate must cascade with wh_f2.
        CALL a_call_json_save_obj(actor, r, union_sub_id, jsonb_build_object('-1',u_sub_ref,'-16',u_ver,'-2','P18_U_TO_ENUM','-8',transfer_ref), saved);
        ASSERT NOT r.failed, format('Union transfer site -> enum failed: %s', r.msg);
        u_ver := (saved->>'-16')::bigint;
        CALL a_call_json_save_obj(actor, r, union_sub_id, jsonb_build_object('-1',u_sub_ref,'-16',u_ver,'-2','P18_U_TO_WH2','-8',wh_f2), saved);
        ASSERT NOT r.failed, format('Union transfer enum -> warehouse failed: %s', r.msg);
        SELECT * INTO STRICT wh_row FROM demo_warehouse WHERE ref$ = wh_f2;
        CALL a_call_delete_obj(actor, r, wh_row, removed);
        ASSERT NOT r.failed AND removed
           AND NOT EXISTS (SELECT FROM p18_union_sub WHERE ref$ = u_sub_ref)
           AND EXISTS (SELECT FROM p18_union_sub WHERE owner$ = site_app_ref AND description$ = 'P21_U_SITE'),
            'Subordinate moved to warehouse must cascade while site-owned subordinate survives';

        -- Nonexistent enum, site, and warehouse must all fail cleanly.
        r := NULL; r.failed := false;
        CALL a_call_json_save_obj(actor, r, union_sub_id, jsonb_build_object('-2','P18_U_BAD_E','-8',missing_enum), saved);
        ASSERT r.failed AND r.msg::text LIKE '%Owner object does not exist%', format('Union missing enum must fail: %s', r.msg);
        r := NULL; r.failed := false;
        CALL a_call_json_save_obj(actor, r, union_sub_id, jsonb_build_object('-2','P21_U_BAD_S','-8',missing_site), saved);
        ASSERT r.failed AND r.msg::text LIKE '%Owner object does not exist%', format('Union missing site must fail: %s', r.msg);
        r := NULL; r.failed := false;
        CALL a_call_json_save_obj(actor, r, union_sub_id, jsonb_build_object('-2','P18_U_BAD_W','-8',missing_wh), saved);
        ASSERT r.failed AND r.msg::text LIKE '%Owner object does not exist%', format('Union missing warehouse must fail: %s', r.msg);
    END;

    -- 14. POST208-23: cascade must terminate in a single bounded pass and refuse atomically when BeforeDelete
    --     spawns replacement children/subordinates in the same owner$, parent$, or self-deepening branch.
    -- 14a. Same-branch owner$ replacement (subordinate BeforeDelete spawns replacement under same owner).
    r := NULL; r.failed := false;
    CALL a_call_json_save_obj(actor, r, wh_id, '{"-2":"P23_OWN","-3":"P23OW"}', saved);
    ASSERT NOT r.failed, r.msg::text; wh_f1 := (saved->>'-1')::uuid;
    CALL a_call_json_save_obj(actor, r, ticket_id, jsonb_build_object('-2','P23_LOOP_TK','-8',wh_f1), saved);
    ASSERT NOT r.failed, r.msg::text; t1 := (saved->>'-1')::uuid;
    DELETE FROM pub05_spawn_ticket;
    INSERT INTO pub05_spawn_ticket(on_desc, owner_wh, spawn_desc, max_spawns) VALUES ('P23_LOOP_TK', wh_f1, 'P23_LOOP_TK', 5);
    PERFORM setval('pg_temp.pub05_spawn_seq', 1, false);
    TRUNCATE pub05_log; TRUNCATE pub05_audit;
    SELECT * INTO STRICT wh_row FROM demo_warehouse WHERE ref$ = wh_f1;
    r := NULL; r.failed := false;
    CALL a_call_delete_obj(actor, r, wh_row, removed);
    DELETE FROM pub05_spawn_ticket;
    ASSERT r.failed AND NOT removed AND r.msg::text LIKE '%subordinate object dependency%',
        format('Expected bounded atomic refusal for same-branch owner$ replacement: %s', r.msg);
    ASSERT (SELECT last_value = 1 AND is_called FROM pg_temp.pub05_spawn_seq),
        'Bounded owner$ cascade must invoke BeforeDelete only for the initial subordinate';
    ASSERT EXISTS (SELECT FROM demo_warehouse WHERE ref$ = wh_f1)
       AND (SELECT count(*) = 1 FROM demo_feature_ticket WHERE owner$ = wh_f1)
       AND EXISTS (SELECT FROM demo_feature_ticket WHERE ref$ = t1 AND owner$ = wh_f1),
        'Rolled-back owner$ replacement must preserve original owner and single initial ticket';
    ASSERT NOT EXISTS (SELECT FROM pub05_audit WHERE event = '_$Data$_.Delete'),
        'Refused owner$ replacement delete must emit zero Delete audit notices';
    TRUNCATE pub05_audit;
    r := NULL; r.failed := false;
    CALL a_call_delete_obj(actor, r, wh_row, removed);
    ASSERT NOT r.failed AND removed
       AND NOT EXISTS (SELECT FROM demo_warehouse WHERE ref$ = wh_f1)
       AND NOT EXISTS (SELECT FROM demo_feature_ticket WHERE owner$ = wh_f1)
       AND (SELECT count(*) = 2 FROM pub05_audit WHERE event = '_$Data$_.Delete'),
        'Control owner$ cascade delete must succeed cleanly';

    -- 14b. Same-branch parent$ replacement (child BeforeDelete spawns replacement under same parent folder).
    r := NULL; r.failed := false;
    CALL a_call_json_save_obj(actor, r, wh_id, '{"-2":"P23_GRP","-7":true}', saved);
    ASSERT NOT r.failed, r.msg::text; wh_f1 := (saved->>'-1')::uuid;
    CALL a_call_json_save_obj(actor, r, wh_id, jsonb_build_object('-2','P23_LOOP_CH','-3','P23C0','-6',wh_f1), saved);
    ASSERT NOT r.failed, r.msg::text; wh_it := (saved->>'-1')::uuid;
    DELETE FROM pub05_spawn_child;
    INSERT INTO pub05_spawn_child(on_desc, parent_wh, spawn_desc, max_spawns) VALUES ('P23_LOOP_CH', wh_f1, 'P23_LOOP_CH', 5);
    PERFORM setval('pg_temp.pub05_spawn_seq', 1, false);
    TRUNCATE pub05_log; TRUNCATE pub05_audit;
    SELECT * INTO STRICT wh_row FROM demo_warehouse WHERE ref$ = wh_f1;
    r := NULL; r.failed := false;
    CALL a_call_delete_obj(actor, r, wh_row, removed);
    DELETE FROM pub05_spawn_child;
    ASSERT r.failed AND NOT removed AND r.msg::text LIKE '%hierarchical child dependency%',
        format('Expected bounded atomic refusal for same-branch parent$ replacement: %s', r.msg);
    ASSERT (SELECT last_value = 1 AND is_called FROM pg_temp.pub05_spawn_seq),
        'Bounded parent$ cascade must invoke BeforeDelete only for the initial child';
    ASSERT EXISTS (SELECT FROM demo_warehouse WHERE ref$ = wh_f1)
       AND (SELECT count(*) = 1 FROM demo_warehouse WHERE parent$ = wh_f1)
       AND EXISTS (SELECT FROM demo_warehouse WHERE ref$ = wh_it AND parent$ = wh_f1),
        'Rolled-back parent$ replacement must preserve original folder and single initial child';
    ASSERT NOT EXISTS (SELECT FROM pub05_audit WHERE event = '_$Data$_.Delete'),
        'Refused parent$ replacement delete must emit zero Delete audit notices';
    TRUNCATE pub05_audit;
    r := NULL; r.failed := false;
    CALL a_call_delete_obj(actor, r, wh_row, removed);
    ASSERT NOT r.failed AND removed
       AND NOT EXISTS (SELECT FROM demo_warehouse WHERE ref$ IN (wh_f1, wh_it) OR parent$ = wh_f1)
       AND (SELECT count(*) = 2 FROM pub05_audit WHERE event = '_$Data$_.Delete'),
        'Control parent$ cascade delete must succeed cleanly';

    -- 14c. Self-spawning root BeforeDelete creating a child under the deleting folder itself.
    r := NULL; r.failed := false;
    CALL a_call_json_save_obj(actor, r, wh_id, '{"-2":"P23_SELF_GRP","-7":true}', saved);
    ASSERT NOT r.failed, r.msg::text; wh_f1 := (saved->>'-1')::uuid;
    DELETE FROM pub05_spawn_child;
    INSERT INTO pub05_spawn_child(on_desc, parent_wh, spawn_desc, max_spawns) VALUES ('P23_SELF_GRP', wh_f1, 'P23_SELF_GRP', 5);
    PERFORM setval('pg_temp.pub05_spawn_seq', 1, false);
    TRUNCATE pub05_log; TRUNCATE pub05_audit;
    SELECT * INTO STRICT wh_row FROM demo_warehouse WHERE ref$ = wh_f1;
    r := NULL; r.failed := false;
    CALL a_call_delete_obj(actor, r, wh_row, removed);
    DELETE FROM pub05_spawn_child;
    ASSERT r.failed AND NOT removed AND r.msg::text LIKE '%hierarchical child dependency%',
        format('Expected bounded atomic refusal for self-spawning folder BeforeDelete: %s', r.msg);
    ASSERT (SELECT last_value = 1 AND is_called FROM pg_temp.pub05_spawn_seq),
        'Self-spawning BeforeDelete must not recurse into newly created child';
    ASSERT EXISTS (SELECT FROM demo_warehouse WHERE ref$ = wh_f1)
       AND NOT EXISTS (SELECT FROM demo_warehouse WHERE parent$ = wh_f1)
       AND NOT EXISTS (SELECT FROM pub05_audit WHERE event = '_$Data$_.Delete'),
        'Rolled-back self-spawning folder delete must preserve folder with zero children and zero Delete audit';
    TRUNCATE pub05_audit;
    r := NULL; r.failed := false;
    CALL a_call_delete_obj(actor, r, wh_row, removed);
    ASSERT NOT r.failed AND removed
       AND NOT EXISTS (SELECT FROM demo_warehouse WHERE ref$ = wh_f1)
       AND (SELECT count(*) = 1 FROM pub05_audit WHERE event = '_$Data$_.Delete'),
        'Control empty folder delete must succeed cleanly';

    -- 14d. POST208-27: BeforeDelete on folder A grows an unvisited branch by creating C under
    --      existing child folder B (and would repeat on B -> C -> D ...). Root BFS subtree bound
    --      must refuse atomically, preserve A and B, roll back C, and emit zero Delete audit notices.
    r := NULL; r.failed := false;
    CALL a_call_json_save_obj(actor, r, wh_id, '{"-2":"P27_GROW","-7":true}', saved);
    ASSERT NOT r.failed, r.msg::text; wh_f1 := (saved->>'-1')::uuid;
    CALL a_call_json_save_obj(actor, r, wh_id, jsonb_build_object('-2','P27_GROW','-7',true,'-6',wh_f1), saved);
    ASSERT NOT r.failed, r.msg::text; wh_f2 := (saved->>'-1')::uuid;
    DELETE FROM pub05_grow_unvisited;
    INSERT INTO pub05_grow_unvisited(on_desc, max_spawns) VALUES ('P27_GROW', 5);
    PERFORM setval('pg_temp.pub05_spawn_seq', 1, false);
    TRUNCATE pub05_audit;
    SELECT * INTO STRICT wh_row FROM demo_warehouse WHERE ref$ = wh_f1;
    r := NULL; r.failed := false;
    CALL a_call_delete_obj(actor, r, wh_row, removed);
    DELETE FROM pub05_grow_unvisited;
    ASSERT r.failed AND NOT removed AND r.msg::text LIKE '%hierarchical child dependency%',
        format('Expected atomic refusal when BeforeDelete grew unvisited branch: %s', r.msg);
    ASSERT (SELECT last_value = 2 AND is_called FROM pg_temp.pub05_spawn_seq),
        'Whole-operation subtree bound must visit only initial nodes A and B, never handler-created grandchild C';
    ASSERT EXISTS (SELECT FROM demo_warehouse WHERE ref$ = wh_f1)
       AND EXISTS (SELECT FROM demo_warehouse WHERE ref$ = wh_f2 AND parent$ = wh_f1)
       AND NOT EXISTS (SELECT FROM demo_warehouse WHERE parent$ = wh_f2),
        'Rolled-back unvisited-branch growth must preserve A and B with zero grandchildren';
    ASSERT NOT EXISTS (SELECT FROM pub05_audit WHERE event = '_$Data$_.Delete'),
        'Refused unvisited-branch delete must emit zero Delete audit notices';
    TRUNCATE pub05_audit;
    r := NULL; r.failed := false;
    CALL a_call_delete_obj(actor, r, wh_row, removed);
    ASSERT NOT r.failed AND removed
       AND NOT EXISTS (SELECT FROM demo_warehouse WHERE ref$ IN (wh_f1, wh_f2))
       AND (SELECT count(*) = 2 FROM pub05_audit WHERE event = '_$Data$_.Delete'),
        'Control two-folder cascade delete must succeed cleanly';

    -- 14e. POST208-27 control: large finite initial tree (25 nodes across 4 hierarchy levels + owner$ subordinates)
    --      must cascade completely and emit 25 Delete audit notices.
    DECLARE
        big_root uuid;
        lvl1 uuid;
        lvl2 uuid;
        leaf uuid;
        big_whs uuid[] := '{}';
        big_tks uuid[] := '{}';
        i int;
        j int;
        k int;
    BEGIN
        r := NULL; r.failed := false;
        CALL a_call_json_save_obj(actor, r, wh_id, '{"-2":"P27_BIG_ROOT","-7":true}', saved);
        ASSERT NOT r.failed, r.msg::text; big_root := (saved->>'-1')::uuid;
        big_whs := array_append(big_whs, big_root);
        CALL a_call_json_save_obj(actor, r, ticket_id, jsonb_build_object('-2','P27_TK_ROOT','-8',big_root), saved);
        ASSERT NOT r.failed, r.msg::text; big_tks := array_append(big_tks, (saved->>'-1')::uuid);
        FOR i IN 1..3 LOOP
            CALL a_call_json_save_obj(actor, r, wh_id, jsonb_build_object('-2','P27_L1_'||i,'-7',true,'-6',big_root), saved);
            ASSERT NOT r.failed, r.msg::text; lvl1 := (saved->>'-1')::uuid;
            big_whs := array_append(big_whs, lvl1);
            CALL a_call_json_save_obj(actor, r, ticket_id, jsonb_build_object('-2','P27_TK_L1_'||i,'-8',lvl1), saved);
            ASSERT NOT r.failed, r.msg::text; big_tks := array_append(big_tks, (saved->>'-1')::uuid);
            FOR j IN 1..2 LOOP
                CALL a_call_json_save_obj(actor, r, wh_id, jsonb_build_object('-2','P27_L2_'||i||'_'||j,'-7',true,'-6',lvl1), saved);
                ASSERT NOT r.failed, r.msg::text; lvl2 := (saved->>'-1')::uuid;
                big_whs := array_append(big_whs, lvl2);
                FOR k IN 1..2 LOOP
                    CALL a_call_json_save_obj(actor, r, wh_id, jsonb_build_object('-2','P27_LF_'||i||'_'||j||'_'||k,'-3','P27'||i||j||k,'-6',lvl2), saved);
                    ASSERT NOT r.failed, r.msg::text; leaf := (saved->>'-1')::uuid;
                    big_whs := array_append(big_whs, leaf);
                END LOOP;
            END LOOP;
        END LOOP;
        ASSERT cardinality(big_whs) = 22 AND cardinality(big_tks) = 4, 'Expected 22 warehouses + 4 tickets';
        TRUNCATE pub05_audit;
        SELECT * INTO STRICT wh_row FROM demo_warehouse WHERE ref$ = big_root;
        r := NULL; r.failed := false;
        CALL a_call_delete_obj(actor, r, wh_row, removed);
        ASSERT NOT r.failed AND removed, format('Large finite tree cascade failed: %s', r.msg);
        ASSERT NOT EXISTS (SELECT FROM demo_warehouse WHERE ref$ = ANY(big_whs))
           AND NOT EXISTS (SELECT FROM demo_feature_ticket WHERE ref$ = ANY(big_tks))
           AND (SELECT count(*) = 26 FROM pub05_audit WHERE event = '_$Data$_.Delete'),
            'Large finite initial tree must cascade all 26 nodes and emit 26 Delete audit notices';
    END;

    -- 15. POST208-24 & POST208-26: active recorder register movement written during OnDelete or after
    --     document deletion must be refused while existing-document writes and empty-set clearing succeed.
    DECLARE
        mv_wh uuid;
        mv_sku uuid;
        base_bal numeric;
        mv demo_sku_stock;
        mv_rows demo_sku_stock[];
    BEGIN
        SELECT ref$ INTO STRICT mv_wh FROM demo_warehouse WHERE NOT coalesce(is_group$, false) ORDER BY ref$ LIMIT 1;
        SELECT ref$ INTO STRICT mv_sku FROM demo_sku WHERE NOT coalesce(is_group$, false) ORDER BY ref$ LIMIT 1;
        SELECT d.* INTO STRICT doc_row FROM demo_purchase_receipt d LIMIT 1;
        doc_row.ref$ := NULL;
        doc_row.version$ := 0;
        doc_row.code$ := NULL;
        doc_row.predefined_name$ := NULL;
        doc_row.posted$ := false;
        doc_row.is_deleted$ := false;
        SELECT greatest(localtimestamp, max(date$) + interval '1 day') INTO doc_row.date$ FROM demo_purchase_receipt;
        r := NULL; r.failed := false;
        CALL a_call_save_obj(actor, r, doc_row);
        ASSERT NOT r.failed, format('Creating test document for POST208-24 failed: %s', r.msg);
        doc_ref := doc_row.ref$;
        ASSERT NOT EXISTS (SELECT FROM demo_sku_stock WHERE recorder$ = doc_ref),
            'Unposted test document must start with zero movements';
        SELECT coalesce((SELECT quantity$::numeric FROM "demo_sku_stock$balance" WHERE warehouse$ = mv_wh AND sku$ = mv_sku), 0)
          INTO base_bal;

        -- Existing document: ordinary replace (+7) and append (+3) succeed, empty replace clears cleanly.
        mv := NULL; mv.is_debit$ := true; mv.active$ := true; mv.rn$ := 1;
        mv.period$ := localtimestamp; mv.recorder$ := doc_ref; mv.warehouse$ := mv_wh; mv.sku$ := mv_sku; mv.quantity$ := 7;
        mv_rows := ARRAY[mv];
        r := NULL; r.failed := false;
        CALL a_call_save_register_set(actor, r, doc_ref, mv_rows, 'replace');
        ASSERT NOT r.failed, format('Existing document replace failed: %s', r.msg);
        mv.rn$ := 2; mv.quantity$ := 3; mv_rows := ARRAY[mv];
        r := NULL; r.failed := false;
        CALL a_call_save_register_set(actor, r, doc_ref, mv_rows, 'append');
        ASSERT NOT r.failed, format('Existing document append failed: %s', r.msg);
        ASSERT coalesce((SELECT quantity$::numeric FROM "demo_sku_stock$balance" WHERE warehouse$ = mv_wh AND sku$ = mv_sku), 0) = base_bal + 10,
            'Existing document replace + append must advance balance by 10';
        mv_rows := '{}';
        r := NULL; r.failed := false;
        CALL a_call_save_register_set(actor, r, doc_ref, mv_rows, 'replace');
        ASSERT NOT r.failed
           AND NOT EXISTS (SELECT FROM demo_sku_stock WHERE recorder$ = doc_ref)
           AND coalesce((SELECT quantity$::numeric FROM "demo_sku_stock$balance" WHERE warehouse$ = mv_wh AND sku$ = mv_sku), 0) = base_bal,
            format('Empty replace clearing failed: %s', r.msg);

        -- Refusal branch 15a: OnDelete writes an active debit movement of 7 via ordinary a_call_save_register_set
        -- (caught directly by POST208-26 recorder existence check and rolled back atomically).
        DELETE FROM pub05_on_delete_movement;
        INSERT INTO pub05_on_delete_movement(doc_ref, wh_ref, sku_ref, qty, load_mode) VALUES (doc_ref, mv_wh, mv_sku, 7, false);
        TRUNCATE pub05_audit;
        r := NULL; r.failed := false;
        CALL a_call_delete_obj(actor, r, doc_row, removed);
        DELETE FROM pub05_on_delete_movement;
        ASSERT r.failed AND NOT removed AND r.msg::text LIKE '%recorder was deleted or does not exist%',
            format('Ordinary OnDelete writing recorder movements must refuse atomically: %s', r.msg);
        ASSERT EXISTS (SELECT FROM demo_purchase_receipt WHERE ref$ = doc_ref)
           AND NOT EXISTS (SELECT FROM demo_sku_stock WHERE recorder$ = doc_ref)
           AND coalesce((SELECT quantity$::numeric FROM "demo_sku_stock$balance" WHERE warehouse$ = mv_wh AND sku$ = mv_sku), 0) = base_bal
           AND NOT EXISTS (SELECT FROM pub05_audit WHERE event = '_$Data$_.Delete'),
            'Rolled-back ordinary OnDelete movement must preserve document, balance, and emit zero Delete audit';

        -- Refusal branch 15b: OnDelete writes an active debit movement of 7 via in_load_mode=true
        -- (bypassing POST208-26, caught by POST208-24 post-OnDelete recorder check and rolled back atomically).
        INSERT INTO pub05_on_delete_movement(doc_ref, wh_ref, sku_ref, qty, load_mode) VALUES (doc_ref, mv_wh, mv_sku, 7, true);
        TRUNCATE pub05_audit;
        r := NULL; r.failed := false;
        CALL a_call_delete_obj(actor, r, doc_row, removed);
        DELETE FROM pub05_on_delete_movement;
        ASSERT r.failed AND NOT removed AND r.msg::text LIKE '%register movements for a deleted recorder%',
            format('Load-mode OnDelete writing recorder movements must refuse atomically: %s', r.msg);
        ASSERT EXISTS (SELECT FROM demo_purchase_receipt WHERE ref$ = doc_ref),
            'Rolled-back document must remain physically present';
        ASSERT NOT EXISTS (SELECT FROM demo_sku_stock WHERE recorder$ = doc_ref),
            'Rolled-back OnDelete movement must not persist';
        ASSERT coalesce((SELECT quantity$::numeric FROM "demo_sku_stock$balance" WHERE warehouse$ = mv_wh AND sku$ = mv_sku), 0) = base_bal,
            'Rolled-back OnDelete movement must leave demo_sku_stock$balance unchanged';
        ASSERT NOT EXISTS (SELECT FROM pub05_audit WHERE event = '_$Data$_.Delete'),
            'Refused recorder delete must emit zero Delete audit notices';

        -- Clean success branch: without rogue OnDelete movement, document deletes cleanly with 1 Delete audit.
        TRUNCATE pub05_audit;
        r := NULL; r.failed := false;
        CALL a_call_delete_obj(actor, r, doc_row, removed);
        ASSERT NOT r.failed AND removed, format('Clean document delete failed: %s', r.msg);
        ASSERT NOT EXISTS (SELECT FROM demo_purchase_receipt WHERE ref$ = doc_ref),
            'Cleanly deleted document must be physically absent';
        ASSERT NOT EXISTS (SELECT FROM demo_sku_stock WHERE recorder$ = doc_ref),
            'Cleanly deleted document must have zero movements';
        ASSERT coalesce((SELECT quantity$::numeric FROM "demo_sku_stock$balance" WHERE warehouse$ = mv_wh AND sku$ = mv_sku), 0) = base_bal,
            'Clean unposted document delete must preserve demo_sku_stock$balance';
        ASSERT (SELECT count(*) = 1 FROM pub05_audit WHERE event = '_$Data$_.Delete' AND object_ref = doc_ref),
            'Clean document delete must emit exactly 1 Delete audit notice';

        -- POST208-26: after deletion, non-empty replace and append must be refused while empty replace still clears cleanly.
        mv.rn$ := 1; mv.quantity$ := 7; mv_rows := ARRAY[mv];
        r := NULL; r.failed := false;
        CALL a_call_save_register_set(actor, r, doc_ref, mv_rows, 'replace');
        ASSERT r.failed AND r.msg::text LIKE '%recorder was deleted or does not exist%',
            format('Post-delete replace must be refused: %s', r.msg);
        mv_rows := ARRAY[mv];
        r := NULL; r.failed := false;
        CALL a_call_save_register_set(actor, r, doc_ref, mv_rows, 'append');
        ASSERT r.failed AND r.msg::text LIKE '%recorder was deleted or does not exist%',
            format('Post-delete append must be refused: %s', r.msg);
        ASSERT NOT EXISTS (SELECT FROM demo_sku_stock WHERE recorder$ = doc_ref)
           AND coalesce((SELECT quantity$::numeric FROM "demo_sku_stock$balance" WHERE warehouse$ = mv_wh AND sku$ = mv_sku), 0) = base_bal,
            'Refused post-delete writes must leave zero movements and unchanged balance';
        mv_rows := '{}';
        r := NULL; r.failed := false;
        CALL a_call_save_register_set(actor, r, doc_ref, mv_rows, 'replace');
        ASSERT NOT r.failed, format('Empty-set replace clearing on deleted recorder must still succeed: %s', r.msg);
    END;

    -- 16. POST208-31: during an ordinary multi-object cascade A -> B, if root OnDelete(A) imports
    --     (in_load_mode=true) a subordinate (owner$=B), hierarchical child (parent$=B), or master$
    --     register row (warehouse$=B) referencing already-deleted child B, the whole cascade must
    --     fail atomically, preserve A and B, roll back the imported row, and emit zero Delete notices.
    --     Standalone authorized server import with a forward owner$ reference must still succeed.
    DECLARE
        p31_root uuid;
        p31_child uuid;
        p31_wh demo_warehouse;
        p31_fwd_owner uuid := a_uuid_v7(right(wh_id, 4));
        p31_fwd_tk uuid := a_uuid_v7(right(ticket_id, 4));
    BEGIN
        r := NULL; r.failed := false;
        CALL a_call_json_save_obj(actor, r, wh_id, '{"-2":"P31_ROOT","-3":"P31R","-7":true}', saved);
        ASSERT NOT r.failed, r.msg::text; p31_root := (saved->>'-1')::uuid;
        CALL a_call_json_save_obj(actor, r, wh_id, jsonb_build_object('-2','P31_CHILD','-3','P31C','-7',true,'-6',p31_root), saved);
        ASSERT NOT r.failed, r.msg::text; p31_child := (saved->>'-1')::uuid;

        -- 16a. OnDelete(A) imports subordinate ticket with owner$=B
        DELETE FROM pub05_on_delete_import;
        INSERT INTO pub05_on_delete_import VALUES (p31_root, 'owner', p31_child);
        PERFORM setval('pg_temp.pub05_spawn_seq', 1, false);
        TRUNCATE pub05_audit;
        SELECT * INTO STRICT p31_wh FROM demo_warehouse WHERE ref$ = p31_root;
        r := NULL; r.failed := false;
        CALL a_call_delete_obj(actor, r, p31_wh, removed);
        DELETE FROM pub05_on_delete_import;
        ASSERT (SELECT is_called FROM pg_temp.pub05_spawn_seq), 'OnDelete(A) must attempt owner$ import';
        ASSERT r.failed AND NOT removed AND r.msg::text LIKE '%subordinate object dependency%',
            format('POST208-31 owner$ import must be refused atomically: %s', r.msg);
        ASSERT (SELECT count(*) = 2 FROM demo_warehouse WHERE ref$ IN (p31_root, p31_child))
           AND NOT EXISTS (SELECT FROM demo_feature_ticket WHERE owner$ = p31_child)
           AND NOT EXISTS (SELECT FROM pub05_audit WHERE event = '_$Data$_.Delete'),
            'POST208-31 owner$ rollback must preserve A & B, drop ticket, and emit 0 Delete notices';

        -- 16b. OnDelete(A) imports hierarchical child with parent$=B
        --      (temporarily bypass demo_warehouse custom BeforeWrite so the load-mode import actually
        --       inserts the rogue row and exercises the platform POST208-31 parent$ cascade check).
        DECLARE
            orig_wh_bw text[];
        BEGIN
            SELECT before_write INTO STRICT orig_wh_bw FROM a_type_map WHERE type_name = 'demo_warehouse' AND t_typ = 't';
            UPDATE a_type_map SET before_write = '{}' WHERE type_name = 'demo_warehouse' AND t_typ = 't';
            INSERT INTO pub05_on_delete_import VALUES (p31_root, 'parent', p31_child);
            PERFORM setval('pg_temp.pub05_spawn_seq', 1, false);
            TRUNCATE pub05_audit;
            SELECT * INTO STRICT p31_wh FROM demo_warehouse WHERE ref$ = p31_root;
            r := NULL; r.failed := false;
            CALL a_call_delete_obj(actor, r, p31_wh, removed);
            DELETE FROM pub05_on_delete_import;
            UPDATE a_type_map SET before_write = orig_wh_bw WHERE type_name = 'demo_warehouse' AND t_typ = 't';
            ASSERT (SELECT is_called FROM pg_temp.pub05_spawn_seq), 'OnDelete(A) must attempt parent$ import';
            ASSERT r.failed AND NOT removed AND r.msg::text LIKE '%hierarchical child dependency%',
                format('POST208-31 parent$ import must be refused atomically: %s', r.msg);
            ASSERT (SELECT count(*) = 2 FROM demo_warehouse WHERE ref$ IN (p31_root, p31_child))
               AND NOT EXISTS (SELECT FROM demo_warehouse WHERE parent$ = p31_child)
               AND NOT EXISTS (SELECT FROM pub05_audit WHERE event = '_$Data$_.Delete'),
                'POST208-31 parent$ rollback must preserve A & B, drop child, and emit 0 Delete notices';
        END;

        -- 16c. OnDelete(A) imports master$ register row with warehouse$=B
        INSERT INTO pub05_on_delete_import VALUES (p31_root, 'master', p31_child);
        PERFORM setval('pg_temp.pub05_spawn_seq', 1, false);
        TRUNCATE pub05_audit;
        SELECT * INTO STRICT p31_wh FROM demo_warehouse WHERE ref$ = p31_root;
        r := NULL; r.failed := false;
        CALL a_call_delete_obj(actor, r, p31_wh, removed);
        DELETE FROM pub05_on_delete_import;
        ASSERT (SELECT is_called FROM pg_temp.pub05_spawn_seq), 'OnDelete(A) must attempt master$ import';
        ASSERT r.failed AND NOT removed AND r.msg::text LIKE '%master register dependency%',
            format('POST208-31 master$ import must be refused atomically: %s', r.msg);
        ASSERT (SELECT count(*) = 2 FROM demo_warehouse WHERE ref$ IN (p31_root, p31_child))
           AND NOT EXISTS (SELECT FROM demo_feat_tariff WHERE warehouse$ = p31_child)
           AND NOT EXISTS (SELECT FROM "demo_feat_tariff$slice_last" WHERE warehouse$ = p31_child)
           AND NOT EXISTS (SELECT FROM pub05_audit WHERE event = '_$Data$_.Delete'),
            'POST208-31 master$ rollback must preserve A & B, drop tariff row & slice, and emit 0 Delete notices';

        -- 16d. Control clean cascade A -> B succeeds (2 Delete notices) and standalone load-mode import
        --      with forward/nonexistent owner$ preserves its contract.
        TRUNCATE pub05_audit;
        SELECT * INTO STRICT p31_wh FROM demo_warehouse WHERE ref$ = p31_root;
        r := NULL; r.failed := false;
        CALL a_call_delete_obj(actor, r, p31_wh, removed);
        ASSERT NOT r.failed AND removed
           AND NOT EXISTS (SELECT FROM demo_warehouse WHERE ref$ IN (p31_root, p31_child))
           AND (SELECT count(*) = 2 FROM pub05_audit WHERE event = '_$Data$_.Delete'),
            'POST208-31 control cascade A -> B must remove both folders and emit 2 Delete notices';

        r := NULL; r.failed := false;
        CALL a_call_json_save_obj(actor, r, ticket_id, jsonb_build_object(
            '-1', p31_fwd_tk, '-2', 'P31_STANDALONE_FWD', '-8', p31_fwd_owner
        ), saved, in_load_mode => true);
        ASSERT NOT r.failed AND EXISTS (SELECT FROM demo_feature_ticket WHERE ref$ = p31_fwd_tk AND owner$ = p31_fwd_owner),
            format('Standalone authorized load-mode import with forward owner$ must still succeed: %s', r.msg);
    END;
END $pub05$;

ROLLBACK;
\echo PASS cascade direct delete (hierarchy, subordinates, master/non-master registers, shared md_ref_union, load_mode, cycle, predefined)
