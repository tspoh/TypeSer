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
        AND t.kind IN ('md_catalog','md_document','md_characteristic_type_plan')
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
    response jsonb;
    single_result a_result;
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
        -- Stabilize every potential source, including rows outside the active
        -- site. NOWAIT lets the operator retry instead of holding a partial lock set.
        FOR rel IN SELECT t.id FROM a_reference_tables() t WHERE t.marked AND EXISTS
            (SELECT FROM a_type_field_map f WHERE f.owner_id=t.id AND f.field_id='-6') ORDER BY t.id LOOP
            IF NOT pg_try_advisory_xact_lock(hashtextextended(current_schema() || ':hierarchy:' || rel.id,0)) THEN
                RAISE EXCEPTION 'An object is being written. Retry deletion.';
            END IF;
        END LOOP;
        FOR rel IN SELECT * FROM a_reference_tables() ORDER BY id LOOP
            IF rel.marked AND NOT pg_try_advisory_xact_lock(hashtextextended(current_schema() || ':numbering:' || rel.id,0)) THEN
                RAISE EXCEPTION 'An object is being written. Retry deletion.';
            END IF;
            EXECUTE format('LOCK TABLE %I.%I IN SHARE ROW EXCLUSIVE MODE NOWAIT',current_schema(),rel.table_name);
        END LOOP;
    END IF;
    candidates := a_marked_candidates(ctx,selected);
    SELECT coalesce(array_agg((c->>'ref')::uuid),'{}'),jsonb_object_agg(c->>'ref',c) INTO pending,by_ref
    FROM jsonb_array_elements(candidates) c;
    IF dry_run THEN
        SELECT coalesce(array_agg((c->>'ref')::uuid),'{}'),
               coalesce(jsonb_object_agg(c->>'ref',jsonb_build_object('status','refused',
                   'reason','Deletion requires a BeforeDelete authorization handler')),'{}')
        INTO attempted,states FROM jsonb_array_elements(candidates) c
        JOIN a_type_map t ON t.type_name = c->>'type' WHERE cardinality(t.before_delete) = 0;
    END IF;
    LOOP
        EXIT WHEN cardinality(pending) = 0;
        IF links IS NULL OR NOT dry_run THEN
            SELECT coalesce(jsonb_agg(DISTINCT jsonb_build_object('target',h.target_ref,
                'source',coalesce(h.source_ref,h.recorder_ref),'hierarchy',h.field_path='parent$')),'[]') INTO links
            FROM a_find_references(pending) h WHERE h.blocks_deletion;
        END IF;
        SELECT array_agg(p) INTO free_objects FROM (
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
            -- Inside a closed component, delete descendants before their parents.
            WITH RECURSIVE hierarchy(parent,child) AS (
                SELECT (l->>'target')::uuid,(l->>'source')::uuid FROM jsonb_array_elements(links) l
                WHERE (l->>'hierarchy')::boolean AND (l->>'target')::uuid=ANY(free_objects)
                  AND (l->>'source')::uuid=ANY(free_objects)
            ), depths(ref,depth) AS (
                SELECT f,0 FROM unnest(free_objects) f WHERE NOT EXISTS (SELECT FROM hierarchy h WHERE h.child=f)
                UNION ALL SELECT h.child,d.depth+1 FROM depths d JOIN hierarchy h ON h.parent=d.ref
            )
            SELECT array_agg(f ORDER BY coalesce(d.depth,0) DESC,f) INTO free_objects
            FROM unnest(free_objects) f LEFT JOIN depths d ON d.ref=f;
        END IF;
        progressed := false;
        BEGIN
        FOREACH obj IN ARRAY free_objects LOOP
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
            CALL a_call_www_delete_obj(ctx,single_result,
                jsonb_build_object('1',obj,'2',(candidate->>'version')::bigint),response);
            IF single_result.failed OR (response->>'2')::boolean IS DISTINCT FROM true THEN
                SELECT string_agg((substr(m,3)::jsonb)->>'text',E'\n' ORDER BY n) INTO message
                FROM unnest(single_result.msg) WITH ORDINALITY logs(m,n) WHERE left(m,2) = 'e:';
                IF is_cycle THEN RAISE EXCEPTION '%',coalesce(message,'Deletion refused') USING ERRCODE='P3401'; END IF;
                states := states || jsonb_build_object(obj,jsonb_build_object('status','refused','reason',message));
                attempted := array_append(attempted,obj);
                CONTINUE;
            END IF;
            IF NOT is_cycle THEN
                states := states || jsonb_build_object(obj,jsonb_build_object('status','deleted'));
                pending := array_remove(pending,obj);
                done := array_append(done,obj);
            END IF;
            progressed := true;
        END LOOP;
        IF is_cycle THEN
            IF EXISTS (SELECT FROM a_find_references(free_objects) h WHERE h.blocks_deletion) THEN
                RAISE EXCEPTION 'A deletion handler retained a reference to the cycle' USING ERRCODE='P3401';
            END IF;
            SELECT states || jsonb_object_agg(f,jsonb_build_object('status','deleted')) INTO states FROM unnest(free_objects) f;
            pending := ARRAY(SELECT unnest(pending) EXCEPT SELECT unnest(free_objects));
            done := done || free_objects;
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
    IF NOT dry_run AND cardinality(done) > 0 AND EXISTS (
        SELECT FROM a_find_references(done) h WHERE h.blocks_deletion
    ) THEN
        RAISE EXCEPTION 'A deletion handler created a reference to a removed object. The batch was rolled back.';
    END IF;
    SELECT coalesce(jsonb_agg(c || jsonb_build_object('cycle',(c->>'ref')::uuid = ANY(cycles)) ||
        coalesce(states->(c->>'ref'),jsonb_build_object('status',
        CASE WHEN (c->>'ref')::uuid = ANY(cycles) THEN 'cycle' ELSE 'blocked' END))),'[]') INTO output
    FROM jsonb_array_elements(candidates) c;
END;
$$;
REVOKE ALL ON FUNCTION a_reference_admin(a_ctx), a_marked_candidates(a_ctx,uuid[]) FROM PUBLIC,r1_runtime;
REVOKE ALL ON PROCEDURE a_call_delete_marked_objects(a_ctx,a_result,uuid[],boolean,jsonb) FROM PUBLIC,r1_runtime;
