-- Administration is tied to the admitted real identity. Impersonation cannot
-- promote the effective user or expose configuration-wide dependencies.
CREATE OR REPLACE FUNCTION a_reference_admin(ctx a_ctx) RETURNS boolean
LANGUAGE plpgsql STABLE AS $$
BEGIN
    RETURN ctx.real_user_ref IS NOT NULL AND ctx.real_user_ref = ctx.current_user_ref
        AND EXISTS (SELECT FROM a_auth_user u WHERE u.id = ctx.real_user_ref AND u.dba);
END;
$$;

CREATE OR REPLACE FUNCTION a_marked_candidates(ctx a_ctx, selected uuid[]) RETURNS jsonb
LANGUAGE plpgsql STABLE AS $$
DECLARE
    rel record;
    rows jsonb;
    candidates jsonb := '[]';
BEGIN
    FOR rel IN SELECT * FROM a_reference_tables() t WHERE t.marked AND ctx.site = ANY(t.sites)
        AND t.kind IN ('md_catalog','md_document','md_characteristic_type_plan','md_chart_of_accounts','md_exchange_plan')
        AND (selected IS NULL OR EXISTS (SELECT FROM unnest(selected) v WHERE right(v::text,4) = right(t.id,4)))
        ORDER BY t.table_name
    LOOP
        SELECT q.rows INTO rows FROM a_execute_rls_list_query(format(
            'SELECT 0,jsonb_agg(jsonb_build_object(''ref'',t."ref$",''type'',%L,''type_id'',%L,''name'',coalesce(nullif(presentation(t)::text,''''),t."ref$"::text),
                ''version'',t."version$"::text) ORDER BY t."ref$") FROM %I.%I t WHERE t."is_deleted$"
                AND coalesce(to_jsonb(t)->>''predefined_name$'','''') = '''' %s',
            rel.table_name,rel.id,current_schema(),rel.table_name,
            CASE WHEN selected IS NULL THEN '' ELSE ' AND t."ref$" = ANY(ARRAY(SELECT v::uuid FROM jsonb_array_elements_text($2) v))' END),
            NULL,current_schema(),to_jsonb(selected)) q;
        candidates := candidates || coalesce(rows,'[]');
    END LOOP;
    RETURN candidates;
END;
$$;

CREATE OR REPLACE PROCEDURE a_call_delete_marked_objects(IN ctx a_ctx, INOUT result a_result,
    IN selected uuid[], IN dry_run boolean, INOUT output jsonb)
LANGUAGE plpgsql AS $$
DECLARE
    candidates jsonb;
    by_ref jsonb;
    pending uuid[];
    progressed boolean;
    done uuid[] := '{}';
    attempted uuid[] := '{}';
    states jsonb := '{}';
    links jsonb;
    free_objects uuid[];
    obj uuid;
    candidate jsonb;
    single_result a_result;
    deleted_ok boolean;
    deleted_audit jsonb;
    audit_entry jsonb;
    cascaded_ref uuid;
    cascaded_refs uuid[];
    cycle_extra_deleted uuid[];
    extra_ref uuid;
    is_nested boolean;
    allowed_candidates jsonb;
    done_token text;
    done_rel_name text;
    done_rel regclass;
    done_types_rel_name text;
    done_types_rel regclass;
    done_regs_rel_name text;
    done_regs_rel regclass;
    has_done_rows boolean := false;
    active_audit_token text;
    audit_token text;
    audit_rel_name text;
    nested_rel_name text;
    watch_rel_name text;
    owns_audit_queue boolean := false;
    prev_scope_token text;
    outer_scope_rel regclass;
    scope_token text;
    scope_rel_name text;
    inserted_type_rows integer;
    q_row record;
    emit_ctx a_ctx;
    done_grp record;
    done_exists boolean;
    rec_reg record;
    has_rec_rows boolean;
    new_type_id text;
    rel record;
    message text;
    cycles uuid[];
    is_cycle boolean;
BEGIN
    IF result.failed THEN RETURN; END IF;
    IF NOT coalesce(a_reference_admin(ctx),false) OR ctx.site IS NULL THEN
        RAISE EXCEPTION 'Removing marked objects requires a site administrator';
    END IF;
    IF dry_run IS NULL THEN RAISE EXCEPTION 'A deletion mode is required'; END IF;
    IF NOT dry_run THEN
        IF current_setting('transaction_isolation') NOT IN ('read committed','read uncommitted') THEN
            RAISE EXCEPTION 'Run deletion in a read-committed transaction so the lock covers a fresh snapshot';
        END IF;
        message := a_runtime_write_refusal(ctx);
        IF message IS NOT NULL THEN RAISE EXCEPTION '%',message; END IF;
        IF cardinality(selected) = 0 THEN output := '[]'; RETURN; END IF;
        CALL a_exchange_barrier(true);
        -- Stabilize every potential source, including rows outside the active
        -- site. NOWAIT lets the operator retry instead of holding a partial lock set.
        FOR rel IN SELECT t.id FROM a_reference_tables() t WHERE t.marked AND EXISTS
            (SELECT FROM a_type_field_map f WHERE f.owner_id=t.id AND f.field_id='-6') ORDER BY t.id LOOP
            IF NOT pg_try_advisory_xact_lock(hashtextextended(current_schema() || ':hierarchy:' || rel.id,0)) THEN
                RAISE EXCEPTION 'An object is being written. Retry deletion.';
            END IF;
        END LOOP;
        FOR rel IN SELECT * FROM a_reference_tables() ORDER BY id LOOP
            EXECUTE format('LOCK TABLE %I.%I IN SHARE ROW EXCLUSIVE MODE NOWAIT',current_schema(),rel.table_name);
        END LOOP;
        done_token := replace(gen_random_uuid()::text, '-', '');
        done_rel_name := format('pg_temp.%I', 'a_del_done_' || done_token);
        done_types_rel_name := format('pg_temp.%I', 'a_del_types_' || done_token);
        done_regs_rel_name := format('pg_temp.%I', 'a_del_regs_' || done_token);
        EXECUTE format('CREATE TEMP TABLE %s (type_id text NOT NULL, ref uuid NOT NULL, PRIMARY KEY (type_id, ref)) ON COMMIT DROP', done_rel_name);
        EXECUTE format('REVOKE ALL ON TABLE %s FROM PUBLIC, r1_runtime', done_rel_name);
        EXECUTE format('CREATE TEMP TABLE %s (type_id text PRIMARY KEY, type_name name NOT NULL, class_oid oid NOT NULL) ON COMMIT DROP', done_types_rel_name);
        EXECUTE format('REVOKE ALL ON TABLE %s FROM PUBLIC, r1_runtime', done_types_rel_name);
        EXECUTE format('CREATE TEMP TABLE %s (type_id text NOT NULL, reg_name name NOT NULL, class_oid oid NOT NULL, PRIMARY KEY (type_id, reg_name)) ON COMMIT DROP', done_regs_rel_name);
        EXECUTE format('REVOKE ALL ON TABLE %s FROM PUBLIC, r1_runtime', done_regs_rel_name);
        done_rel := done_rel_name::regclass;
        done_types_rel := done_types_rel_name::regclass;
        done_regs_rel := done_regs_rel_name::regclass;
        active_audit_token := nullif(current_setting('r1.delete_audit_token', true), '');
        IF active_audit_token IS NOT NULL THEN
            IF active_audit_token !~ '^[0-9a-f]{32}$' THEN
                RAISE EXCEPTION 'Delete audit queue does not belong to the active operation';
            END IF;
            SELECT format('%I.%I', n.nspname, c.relname)
              INTO audit_rel_name
              FROM pg_class c
              JOIN pg_namespace n ON n.oid = c.relnamespace
             WHERE c.relnamespace = pg_my_temp_schema()
               AND c.relname = 'a_del_audit_' || active_audit_token
               AND c.relkind = 'r'
               AND pg_get_userbyid(c.relowner) = current_user
               AND obj_description(c.oid, 'pg_class') = 'typeser:delete_audit:' || active_audit_token
               AND NOT has_table_privilege('r1_runtime', c.oid, 'INSERT')
               AND NOT has_table_privilege('r1_runtime', c.oid, 'SELECT');
            SELECT format('%I.%I', n.nspname, c.relname)
              INTO nested_rel_name
              FROM pg_class c
              JOIN pg_namespace n ON n.oid = c.relnamespace
             WHERE c.relnamespace = pg_my_temp_schema()
               AND c.relname = 'a_del_nested_' || active_audit_token
               AND c.relkind = 'r'
               AND pg_get_userbyid(c.relowner) = current_user
               AND obj_description(c.oid, 'pg_class') = 'typeser:delete_nested:' || active_audit_token
               AND NOT has_table_privilege('r1_runtime', c.oid, 'INSERT')
               AND NOT has_table_privilege('r1_runtime', c.oid, 'SELECT');
            SELECT format('%I.%I', n.nspname, c.relname)
              INTO watch_rel_name
              FROM pg_class c
              JOIN pg_namespace n ON n.oid = c.relnamespace
             WHERE c.relnamespace = pg_my_temp_schema()
               AND c.relname = 'a_del_watch_' || active_audit_token
               AND c.relkind = 'r'
               AND pg_get_userbyid(c.relowner) = current_user
               AND obj_description(c.oid, 'pg_class') = 'typeser:delete_watch:' || active_audit_token
               AND NOT has_table_privilege('r1_runtime', c.oid, 'INSERT')
               AND NOT has_table_privilege('r1_runtime', c.oid, 'SELECT');
            IF audit_rel_name IS NULL OR nested_rel_name IS NULL OR watch_rel_name IS NULL THEN
                RAISE EXCEPTION 'Delete audit queue does not belong to the active operation';
            END IF;
        ELSE
            owns_audit_queue := true;
            audit_token := replace(gen_random_uuid()::text, '-', '');
            audit_rel_name := format('pg_temp.%I', 'a_del_audit_' || audit_token);
            nested_rel_name := format('pg_temp.%I', 'a_del_nested_' || audit_token);
            watch_rel_name := format('pg_temp.%I', 'a_del_watch_' || audit_token);
            EXECUTE format(
                'CREATE TEMP TABLE %s (seq bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, real_user_ref uuid, current_user_ref uuid, '
                'request_id uuid, session_id uuid, request_mode text, site uuid, proc text, '
                'type_id text NOT NULL, object_ref uuid NOT NULL, presentation text, version bigint, is_deleted boolean, cascaded boolean NOT NULL DEFAULT false) ON COMMIT DROP',
                audit_rel_name);
            EXECUTE format('REVOKE ALL ON TABLE %s FROM PUBLIC, r1_runtime', audit_rel_name);
            EXECUTE format('COMMENT ON TABLE %s IS %L', audit_rel_name, 'typeser:delete_audit:' || audit_token);
            EXECUTE format(
                'CREATE TEMP TABLE %s (seq bigint PRIMARY KEY, type_id text NOT NULL, object_ref uuid NOT NULL, '
                'presentation text, version bigint, is_deleted boolean, cascaded boolean NOT NULL DEFAULT false) ON COMMIT DROP',
                nested_rel_name);
            EXECUTE format('REVOKE ALL ON TABLE %s FROM PUBLIC, r1_runtime', nested_rel_name);
            EXECUTE format('COMMENT ON TABLE %s IS %L', nested_rel_name, 'typeser:delete_nested:' || audit_token);
            EXECUTE format(
                'CREATE TEMP TABLE %s (class_oid oid PRIMARY KEY, base_writes bigint NOT NULL, is_type_self boolean NOT NULL DEFAULT false) ON COMMIT DROP',
                watch_rel_name);
            EXECUTE format('REVOKE ALL ON TABLE %s FROM PUBLIC, r1_runtime', watch_rel_name);
            EXECUTE format('COMMENT ON TABLE %s IS %L', watch_rel_name, 'typeser:delete_watch:' || audit_token);
            PERFORM set_config('r1.delete_audit_token', audit_token, true);
        END IF;
    END IF;
    BEGIN
    candidates := a_marked_candidates(ctx,selected);
    SELECT coalesce(array_agg((c->>'ref')::uuid),'{}'),jsonb_object_agg(c->>'ref',c) INTO pending,by_ref
    FROM jsonb_array_elements(candidates) c;
    IF NOT dry_run THEN
        prev_scope_token := nullif(current_setting('r1.delete_scope_token', true), '');
        IF prev_scope_token IS NOT NULL THEN
            IF prev_scope_token !~ '^[0-9a-f]{32}$' THEN
                RAISE EXCEPTION 'Delete scope does not belong to the active operation';
            END IF;
            SELECT c.oid::regclass
              INTO outer_scope_rel
              FROM pg_class c
             WHERE c.relnamespace = pg_my_temp_schema()
               AND c.relname = 'a_del_scope_' || prev_scope_token
               AND c.relkind = 'r'
               AND pg_get_userbyid(c.relowner) = current_user
               AND obj_description(c.oid, 'pg_class') = 'typeser:delete_scope:' || prev_scope_token
               AND NOT has_table_privilege('r1_runtime', c.oid, 'INSERT')
               AND NOT has_table_privilege('r1_runtime', c.oid, 'SELECT');
            IF outer_scope_rel IS NULL THEN
                RAISE EXCEPTION 'Delete scope does not belong to the active operation';
            END IF;
        END IF;
        scope_token := replace(gen_random_uuid()::text, '-', '');
        scope_rel_name := format('pg_temp.%I', 'a_del_scope_' || scope_token);
        EXECUTE format('CREATE TEMP TABLE %s (ref uuid PRIMARY KEY, version bigint NOT NULL) ON COMMIT DROP', scope_rel_name);
        EXECUTE format('REVOKE ALL ON TABLE %s FROM PUBLIC, r1_runtime', scope_rel_name);
        EXECUTE format('COMMENT ON TABLE %s IS %L', scope_rel_name, 'typeser:delete_scope:' || scope_token);
        IF outer_scope_rel IS NOT NULL THEN
            -- Nested marked-deletion calls stay bounded by the outer confirmed set and preserve outer initial versions.
            EXECUTE format(
                'INSERT INTO %s (ref, version) '
                'SELECT o.ref, o.version FROM %s o '
                'JOIN (SELECT DISTINCT (c ->> ''ref'')::uuid AS ref FROM jsonb_array_elements($1) c) s ON s.ref = o.ref',
                scope_rel_name, outer_scope_rel) USING candidates;
        ELSE
            EXECUTE format(
                'INSERT INTO %s (ref, version) SELECT (c ->> ''ref'')::uuid, (c ->> ''version'')::bigint FROM jsonb_array_elements($1) c',
                scope_rel_name) USING candidates;
        END IF;
        PERFORM set_config('r1.delete_scope_token', scope_token, true);
    END IF;
    IF dry_run THEN
        SELECT coalesce(array_agg((c->>'ref')::uuid),'{}'),
               coalesce(jsonb_object_agg(c->>'ref',jsonb_build_object('status','refused',
                   'reason','Deletion requires a BeforeDelete authorization handler')),'{}')
        INTO attempted,states FROM jsonb_array_elements(candidates) c
        JOIN a_type_map t ON t.type_name = c->>'type' WHERE cardinality(t.before_delete) = 0;
    END IF;
    FOR rel IN SELECT c->>'type_id' AS id,(c->>'ref')::uuid AS ref
        FROM jsonb_array_elements(candidates) c JOIN a_exchange_plan_binding b ON b.plan_type_id=c->>'type_id'
    LOOP
        IF NOT a_exchange_node_clearance(ctx,rel.id,rel.ref) THEN
            attempted:=array_append(attempted,rel.ref);
            states:=states||jsonb_build_object(rel.ref,jsonb_build_object('status','refused',
                'reason','Exchange node or a dependent row is unavailable'));
        END IF;
    END LOOP;
    LOOP
        EXIT WHEN cardinality(pending) = 0;
        IF links IS NULL OR NOT dry_run THEN
            SELECT coalesce(jsonb_agg(DISTINCT jsonb_build_object('target',h.target_ref,
                'source',coalesce(h.source_ref,h.recorder_ref),'hierarchy',h.field_path IN ('parent$','owner$'))),'[]') INTO links
            FROM a_find_references(pending) h WHERE h.blocks_deletion AND NOT a_exchange_master_hit(h);
        END IF;
        SELECT array_agg(p ORDER BY p) INTO free_objects FROM (
            SELECT unnest(pending) AS p EXCEPT SELECT (l->>'target')::uuid FROM jsonb_array_elements(links) l
            EXCEPT SELECT unnest(attempted)
        ) free;
        is_cycle := free_objects IS NULL;
        IF is_cycle THEN
            -- Choose a strongly connected component with no surviving incoming reference.
            WITH RECURSIVE edges(target,source) AS (
                SELECT (l->>'target')::uuid,(l->>'source')::uuid FROM jsonb_array_elements(links) l
            ), reach(target,source) AS (
                SELECT e.target,e.source FROM edges e WHERE e.target=ANY(pending) AND e.source=ANY(pending)
                UNION SELECT r.target,e.source FROM reach r JOIN edges e ON r.source=e.target WHERE e.source=ANY(pending)
            ), components AS (
                SELECT r.target, array_agg(DISTINCT r.source ORDER BY r.source) members FROM reach r
                JOIN reach back ON back.target=r.source AND back.source=r.target GROUP BY r.target
            )
            SELECT members INTO free_objects FROM components c WHERE c.target=c.members[1] AND NOT c.members && attempted
              AND NOT EXISTS (SELECT FROM edges e WHERE e.target=ANY(c.members) AND NOT coalesce(e.source=ANY(c.members),false))
              ORDER BY c.target LIMIT 1;
        END IF;
        EXIT WHEN free_objects IS NULL;
        IF dry_run THEN
            -- Control reads the physical graph once. Simulate removing each
            -- independent layer, including movements owned by those recorders.
            SELECT states || jsonb_object_agg(f,jsonb_build_object('status','ready')) INTO states FROM unnest(free_objects) f;
            pending := ARRAY(SELECT unnest(pending) EXCEPT SELECT unnest(free_objects));
            SELECT coalesce(jsonb_agg(l),'[]') INTO links FROM jsonb_array_elements(links) l
            WHERE NOT coalesce((l->>'source')::uuid = ANY(free_objects),false);
            CONTINUE;
        END IF;
        IF is_cycle THEN
            -- Inside a closed component, delete descendants and subordinates before their parents/owners.
            WITH RECURSIVE hierarchy(parent,child) AS (
                SELECT (l->>'target')::uuid,(l->>'source')::uuid FROM jsonb_array_elements(links) l
                WHERE (l->>'hierarchy')::boolean AND (l->>'target')::uuid=ANY(free_objects)
                  AND (l->>'source')::uuid=ANY(free_objects) AND (l->>'target')::uuid <> (l->>'source')::uuid
            ), depths(ref,depth,path) AS (
                SELECT f,0,ARRAY[f] FROM unnest(free_objects) f WHERE NOT EXISTS (SELECT FROM hierarchy h WHERE h.child=f)
                UNION ALL SELECT h.child,d.depth+1,d.path || h.child FROM depths d JOIN hierarchy h ON h.parent=d.ref
                WHERE NOT h.child = ANY(d.path)
            )
            SELECT array_agg(f ORDER BY coalesce(d.depth,0) DESC,f) INTO free_objects
            FROM unnest(free_objects) f LEFT JOIN (SELECT ref, max(depth) AS depth FROM depths GROUP BY ref) d ON d.ref=f;
        END IF;
        progressed := false;
        cascaded_refs := '{}';
        cycle_extra_deleted := '{}';
        BEGIN
        FOREACH obj IN ARRAY free_objects LOOP
            IF obj = ANY(cascaded_refs) THEN CONTINUE; END IF;
            candidate := by_ref->obj::text;
            -- Earlier hooks in this same pass may have written a new reference,
            -- removed a mark, or advanced the candidate's version.
            IF a_marked_candidates(ctx,ARRAY[obj]) IS DISTINCT FROM jsonb_build_array(candidate) THEN
                IF is_cycle THEN RAISE EXCEPTION 'A marked member of the cycle changed' USING ERRCODE='P3401'; END IF;
                states := states || jsonb_build_object(obj,jsonb_build_object('status','changed'));
                attempted := array_append(attempted,obj);
                CONTINUE;
            END IF;
            single_result := result;
            CALL a_www_require_type_site(ctx, single_result, candidate ->> 'type_id');
            IF NOT single_result.failed THEN
                IF is_cycle THEN
                    SELECT jsonb_object_agg(f::text, by_ref -> f::text -> 'version')
                      INTO allowed_candidates
                      FROM unnest(free_objects) f;
                ELSE
                    allowed_candidates := jsonb_build_object(obj::text, candidate -> 'version');
                END IF;
                BEGIN
                    CALL a_delete_obj_tracked(ctx, single_result, candidate ->> 'type_id', obj,
                        (candidate ->> 'version')::bigint, false, deleted_ok, deleted_audit,
                        allowed_candidates, true,
                        CASE WHEN has_done_rows OR is_cycle THEN done_rel ELSE NULL END,
                        CASE WHEN has_done_rows OR is_cycle THEN done_types_rel ELSE NULL END,
                        CASE WHEN has_done_rows OR is_cycle THEN done_regs_rel ELSE NULL END);
                    IF NOT single_result.failed AND deleted_ok IS TRUE THEN
                        FOR audit_entry IN SELECT value FROM jsonb_array_elements(deleted_audit) LOOP
                            cascaded_ref := (audit_entry ->> 'ref')::uuid;
                            IF cascaded_ref = obj THEN CONTINUE; END IF;
                            is_nested := coalesce((audit_entry ->> 'nested')::boolean, false);
                            IF NOT is_nested THEN
                                IF NOT (allowed_candidates ? cascaded_ref::text) THEN
                                    RAISE EXCEPTION 'Cascade deletion reached an object outside the confirmed marked set' USING ERRCODE='P3401';
                                END IF;
                                IF (audit_entry ->> 'version')::bigint IS DISTINCT FROM (by_ref -> cascaded_ref::text ->> 'version')::bigint
                                   OR (audit_entry ->> 'is_deleted')::boolean IS DISTINCT FROM true THEN
                                    IF is_cycle THEN RAISE EXCEPTION 'A marked member of the cycle changed' USING ERRCODE='P3401'; END IF;
                                END IF;
                            ELSE
                                IF NOT (by_ref ? cascaded_ref::text) THEN
                                    IF is_cycle THEN
                                        RAISE EXCEPTION 'Cascade deletion reached an object outside the confirmed marked set' USING ERRCODE='P3401';
                                    END IF;
                                    RAISE EXCEPTION 'Cascade deletion reached an object outside the confirmed marked set' USING ERRCODE='P3402';
                                END IF;
                                IF (audit_entry ->> 'version')::bigint IS DISTINCT FROM (by_ref -> cascaded_ref::text ->> 'version')::bigint
                                   OR (audit_entry ->> 'is_deleted')::boolean IS DISTINCT FROM true THEN
                                    IF is_cycle THEN
                                        RAISE EXCEPTION 'A marked member of the cycle changed' USING ERRCODE='P3401';
                                    END IF;
                                    RAISE EXCEPTION 'A selected marked object changed before nested deletion' USING ERRCODE='P3402';
                                END IF;
                            END IF;
                        END LOOP;
                    END IF;
                EXCEPTION WHEN SQLSTATE 'P3402' THEN
                    deleted_ok := false;
                    deleted_audit := '[]'::jsonb;
                    CALL a_log_error(single_result.msg, single_result.failed, SQLERRM);
                END;
            ELSE
                deleted_ok := false;
                deleted_audit := '[]'::jsonb;
            END IF;
            IF single_result.failed OR deleted_ok IS DISTINCT FROM true THEN
                SELECT string_agg((substr(m,3)::jsonb)->>'text',E'\n' ORDER BY n) INTO message
                FROM unnest(single_result.msg) WITH ORDINALITY logs(m,n) WHERE left(m,2) = 'e:';
                IF is_cycle THEN RAISE EXCEPTION '%',coalesce(message,'Deletion refused') USING ERRCODE='P3401'; END IF;
                states := states || jsonb_build_object(obj,jsonb_build_object('status','refused','reason',message));
                attempted := array_append(attempted,obj);
                CONTINUE;
            END IF;
            FOR audit_entry IN SELECT value FROM jsonb_array_elements(deleted_audit) LOOP
                cascaded_ref := (audit_entry ->> 'ref')::uuid;
                IF cascaded_ref = obj THEN CONTINUE; END IF;
                IF NOT (cascaded_ref = ANY(cascaded_refs)) THEN
                    cascaded_refs := array_append(cascaded_refs, cascaded_ref);
                    IF NOT is_cycle THEN
                        IF cascaded_ref = ANY(pending) THEN
                            states := states || jsonb_build_object(cascaded_ref,jsonb_build_object('status','deleted'));
                            pending := array_remove(pending,cascaded_ref);
                        END IF;
                        IF NOT (cascaded_ref = ANY(done)) THEN
                            done := array_append(done,cascaded_ref);
                        END IF;
                    ELSIF NOT (cascaded_ref = ANY(free_objects)) THEN
                        IF NOT (cascaded_ref = ANY(cycle_extra_deleted)) THEN
                            cycle_extra_deleted := array_append(cycle_extra_deleted, cascaded_ref);
                        END IF;
                    END IF;
                END IF;
            END LOOP;
            EXECUTE format(
                'INSERT INTO %s (type_id, ref) SELECT e ->> ''type_id'', (e ->> ''ref'')::uuid FROM jsonb_array_elements($1) e ON CONFLICT DO NOTHING',
                done_rel) USING deleted_audit;
            FOR new_type_id IN
                SELECT DISTINCT e ->> 'type_id'
                FROM jsonb_array_elements(deleted_audit) e
                WHERE e ->> 'type_id' IS NOT NULL
            LOOP
                EXECUTE format(
                    'INSERT INTO %s (type_id, type_name, class_oid) '
                    'SELECT tm.id, tm.type_name, tm.class_oid FROM a_type_map tm '
                    'WHERE tm.id = $1 AND tm.t_typ = ''t'' AND tm.class_oid IS NOT NULL ON CONFLICT DO NOTHING',
                    done_types_rel) USING new_type_id;
                GET DIAGNOSTICS inserted_type_rows = ROW_COUNT;
                IF inserted_type_rows > 0 THEN
                    EXECUTE format(
                        'INSERT INTO %s (type_id, reg_name, class_oid) '
                        'SELECT $1, tm.type_name, tm.class_oid FROM a_type_map tm '
                        'JOIN a_type_field_map fm ON fm.owner_id = tm.id AND fm.field_name = ''recorder$'' '
                        'JOIN a_type_map rt ON rt.id = fm.field_type_id '
                        'WHERE tm.typ IN (''md_info_register'', ''md_accumulation_register'', ''md_turnover_register'', ''md_accounting_register'') '
                        '  AND tm.t_typ = ''t'' AND tm.id ~ ''^1[0-9a-f]{4}$'' AND tm.class_oid IS NOT NULL '
                        '  AND (rt.id = $1 OR $1 = ANY(rt.reference_type_ids)) ON CONFLICT DO NOTHING',
                        done_regs_rel) USING new_type_id;
                END IF;
            END LOOP;
            IF NOT is_cycle THEN
                has_done_rows := true;
                states := states || jsonb_build_object(obj,jsonb_build_object('status','deleted'));
                pending := array_remove(pending,obj);
                IF NOT (obj = ANY(done)) THEN
                    done := array_append(done,obj);
                END IF;
            END IF;
            progressed := true;
        END LOOP;
        IF is_cycle THEN
            IF EXISTS (SELECT FROM a_find_references(free_objects || cycle_extra_deleted) h WHERE h.blocks_deletion) THEN
                RAISE EXCEPTION 'A deletion handler retained a reference to the cycle' USING ERRCODE='P3401';
            END IF;
            has_done_rows := true;
            SELECT states || jsonb_object_agg(f,jsonb_build_object('status','deleted')) INTO states FROM unnest(free_objects) f;
            pending := ARRAY(SELECT unnest(pending) EXCEPT SELECT unnest(free_objects));
            done := done || free_objects;
            FOREACH extra_ref IN ARRAY cycle_extra_deleted LOOP
                IF extra_ref = ANY(pending) THEN
                    states := states || jsonb_build_object(extra_ref,jsonb_build_object('status','deleted'));
                    pending := array_remove(pending,extra_ref);
                END IF;
                IF NOT (extra_ref = ANY(done)) THEN
                    done := array_append(done,extra_ref);
                END IF;
            END LOOP;
        END IF;
        EXCEPTION WHEN SQLSTATE 'P3401' THEN
            SELECT states || jsonb_object_agg(f,jsonb_build_object('status','refused','reason',SQLERRM)) INTO states FROM unnest(free_objects) f;
            attempted := attempted || free_objects;
            progressed := true;
        END;
        EXIT WHEN NOT progressed AND cardinality(attempted)=0;
    END LOOP;
    WITH RECURSIVE edge(a,b) AS (
        SELECT (e->>'target')::uuid,(e->>'source')::uuid FROM jsonb_array_elements(links) e
        WHERE (e->>'target')::uuid = ANY(pending) AND (e->>'source')::uuid = ANY(pending)
    ), reach(a,b) AS (
        SELECT * FROM edge UNION SELECT r.a,e.b FROM reach r JOIN edge e ON e.a = r.b
    ) SELECT coalesce(array_agg(a),'{}') INTO cycles FROM reach WHERE a=b;
    IF NOT dry_run THEN
        IF cardinality(done) > 0 THEN
            IF EXISTS (SELECT FROM a_find_references(done) h WHERE h.blocks_deletion) THEN
                RAISE EXCEPTION 'A deletion handler created a reference to a removed object. The batch was rolled back.';
            END IF;
            FOR done_grp IN EXECUTE format(
                'SELECT type_id, type_name FROM %s ORDER BY type_id',
                done_types_rel)
            LOOP
                EXECUTE format('SELECT EXISTS (SELECT FROM %I.%I t JOIN %s d ON d.type_id = $1 AND t."ref$" = d.ref)',
                    current_schema(), done_grp.type_name, done_rel)
                    INTO done_exists USING done_grp.type_id;
                IF done_exists THEN
                    RAISE EXCEPTION 'A deletion handler recreated a removed object. The batch was rolled back.';
                END IF;
            END LOOP;
            FOR rec_reg IN EXECUTE format(
                'SELECT type_id, reg_name FROM %s ORDER BY type_id, reg_name',
                done_regs_rel)
            LOOP
                EXECUTE format('SELECT EXISTS (SELECT FROM %I.%I r JOIN %s d ON d.type_id = $1 AND r."recorder$" = d.ref)',
                    current_schema(), rec_reg.reg_name, done_rel)
                    INTO has_rec_rows USING rec_reg.type_id;
                IF has_rec_rows THEN
                    RAISE EXCEPTION 'A deletion handler created register movements for a removed recorder. The batch was rolled back.';
                END IF;
            END LOOP;
        END IF;
        IF owns_audit_queue THEN
            FOR q_row IN EXECUTE format('SELECT * FROM %s ORDER BY seq', audit_rel_name) LOOP
                emit_ctx := NULL;
                emit_ctx.real_user_ref := q_row.real_user_ref;
                emit_ctx.current_user_ref := q_row.current_user_ref;
                emit_ctx.request_id := q_row.request_id;
                emit_ctx.session_id := q_row.session_id;
                emit_ctx.request_mode := q_row.request_mode::a_request_mode_enum;
                emit_ctx.site := q_row.site;
                emit_ctx.proc := q_row.proc;
                PERFORM a_event_log_emit(emit_ctx, '_$Data$_.Delete', q_row.object_ref, '', '', 3::smallint, q_row.presentation);
            END LOOP;
            EXECUTE format('DROP TABLE IF EXISTS %s', watch_rel_name);
            EXECUTE format('DROP TABLE IF EXISTS %s', nested_rel_name);
            EXECUTE format('DROP TABLE IF EXISTS %s', audit_rel_name);
            PERFORM set_config('r1.delete_audit_token', '', true);
        END IF;
        IF scope_rel_name IS NOT NULL THEN
            EXECUTE format('DROP TABLE IF EXISTS %s', scope_rel_name);
            PERFORM set_config('r1.delete_scope_token', coalesce(prev_scope_token, ''), true);
        END IF;
        EXECUTE format('DROP TABLE IF EXISTS %s', done_regs_rel_name);
        EXECUTE format('DROP TABLE IF EXISTS %s', done_types_rel_name);
        EXECUTE format('DROP TABLE IF EXISTS %s', done_rel_name);
    END IF;
    EXCEPTION WHEN OTHERS THEN
        IF scope_rel_name IS NOT NULL THEN
            EXECUTE format('DROP TABLE IF EXISTS %s', scope_rel_name);
            PERFORM set_config('r1.delete_scope_token', coalesce(prev_scope_token, ''), true);
        END IF;
        IF done_regs_rel_name IS NOT NULL THEN
            EXECUTE format('DROP TABLE IF EXISTS %s', done_regs_rel_name);
        END IF;
        IF done_types_rel_name IS NOT NULL THEN
            EXECUTE format('DROP TABLE IF EXISTS %s', done_types_rel_name);
        END IF;
        IF done_rel_name IS NOT NULL THEN
            EXECUTE format('DROP TABLE IF EXISTS %s', done_rel_name);
        END IF;
        IF owns_audit_queue THEN
            EXECUTE format('DROP TABLE IF EXISTS %s', watch_rel_name);
            EXECUTE format('DROP TABLE IF EXISTS %s', nested_rel_name);
            EXECUTE format('DROP TABLE IF EXISTS %s', audit_rel_name);
            PERFORM set_config('r1.delete_audit_token', '', true);
        END IF;
        RAISE;
    END;
    SELECT coalesce(jsonb_agg(c || jsonb_build_object('cycle',(c->>'ref')::uuid = ANY(cycles)) ||
        coalesce(states->(c->>'ref'),jsonb_build_object('status',
        CASE WHEN (c->>'ref')::uuid = ANY(cycles) THEN 'cycle' ELSE 'blocked' END))),'[]') INTO output
    FROM jsonb_array_elements(candidates) c;
END;
$$;
REVOKE ALL ON FUNCTION a_reference_admin(a_ctx), a_marked_candidates(a_ctx,uuid[]) FROM PUBLIC,r1_runtime;
REVOKE ALL ON PROCEDURE a_call_delete_marked_objects(a_ctx,a_result,uuid[],boolean,jsonb) FROM PUBLIC,r1_runtime;
