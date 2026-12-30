-- Install the shared routines for object storage, typed values, and deletion.

-- A fixed-snapshot delete cannot see children committed since its snapshot.
-- Use per-backend slots: independent writers share no membership row.
-- A fixed-snapshot delete checks the complete range of writer slots.
CREATE TABLE IF NOT EXISTS a_hierarchy_membership (
    parent uuid NOT NULL, slot integer NOT NULL CHECK (slot>=0),
    PRIMARY KEY (parent,slot)
);
REVOKE ALL ON a_hierarchy_membership FROM PUBLIC, r1_runtime;

-- An advisory lock orders writers. Its companion row also makes a first
-- movement committed after a fixed snapshot cause a serialization retry.
CREATE TABLE IF NOT EXISTS a_register_recorder_guard (
    register_id text NOT NULL, recorder uuid NOT NULL, PRIMARY KEY (register_id,recorder)
);
REVOKE ALL ON a_register_recorder_guard FROM PUBLIC,r1_runtime;

-- Advisory lock orders master-register writers and object deletion. Its
-- companion row makes a newly committed master-register row after a fixed
-- snapshot cause a serialization retry under repeatable read / serializable.
CREATE TABLE IF NOT EXISTS a_register_master_guard (
    register_id text NOT NULL,
    master_ref uuid NOT NULL,
    slot integer NOT NULL CHECK (slot>=0),
    PRIMARY KEY (register_id, master_ref, slot)
);
REVOKE ALL ON a_register_master_guard FROM PUBLIC, r1_runtime;

-- Advisory lock orders subordinate owner writes and object deletion. Its
-- companion row makes a newly committed subordinate after a fixed snapshot
-- cause a serialization retry under repeatable read / serializable.
CREATE TABLE IF NOT EXISTS a_owner_membership (
    owner uuid NOT NULL,
    slot integer NOT NULL CHECK (slot>=0),
    PRIMARY KEY (owner, slot)
);
REVOKE ALL ON a_owner_membership FROM PUBLIC, r1_runtime;

-- Earlier installations hashed children into eight slots. Two unrelated
-- siblings could then wait on the same witness. Widen the private slot
-- column in place under the publication fence, keeping all existing rows.
DO $membership$
DECLARE tab text;
BEGIN
    FOREACH tab IN ARRAY ARRAY['a_owner_membership','a_hierarchy_membership','a_register_master_guard'] LOOP
        IF EXISTS(SELECT FROM pg_attribute WHERE attrelid=format('%I.%I',current_schema(),tab)::regclass
              AND attname='slot' AND NOT attisdropped AND atttypid='smallint'::regtype) THEN
            EXECUTE format('ALTER TABLE %I.%I DROP CONSTRAINT %I, ALTER COLUMN slot TYPE integer,
                ADD CHECK (slot>=0)',current_schema(),tab,tab||'_slot_check');
        END IF;
    END LOOP;
END $membership$;

-- Locks below are local to the database, schema and transaction. Order all
-- known keys by the actual int8 lock id. The high bits encode the resource
-- class. A hash collision can add contention but never identifies a row.
-- jsonb_hash_extended respects jsonb equality (in particular 1 and 1.00).
CREATE OR REPLACE FUNCTION a_tx_key(class integer, domain_name text, identity_key jsonb)
RETURNS bigint LANGUAGE sql STABLE STRICT AS $$
    SELECT ((1024::bigint+class)<<52) |
        (jsonb_hash_extended(identity_key,hashtextextended(
            current_database()||':'||current_schema()||':'||domain_name,0)) & 4503599627370495)
$$;

-- Keep the actual two-int resource names used by explicit data locks.
-- A wait marker must distinguish that namespace from the int8 namespace.
-- Class 94/95 represents legacy ids in the graph only. Physical locks
-- still use the original full keys. A hash match never grants access.
CREATE OR REPLACE FUNCTION a_tx_wait_id(raw_id bigint, form integer)
RETURNS bigint LANGUAGE sql IMMUTABLE STRICT AS $$
    SELECT CASE WHEN form=1 AND raw_id>>60=4 THEN raw_id
        ELSE ((1117::bigint+form)<<52) | (hashint8extended(raw_id,form::bigint) & 4503599627370495) END
$$;

-- A handler, a cascade or another call in this transaction can add a
-- dependency in reverse order. Publish our intended wait before inspecting
-- other backends. Markers are shared, transaction-local, in disjoint classes
-- (1280..1535 for X, 1536..1791 for S). Once the physical lock is granted,
-- the marker ceases to be an edge. Only contention takes this path.
CREATE OR REPLACE FUNCTION a_tx_wait(raw_id bigint,form integer,shared boolean)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE resource bigint:=a_tx_wait_id(raw_id,form);
BEGIN
    PERFORM pg_advisory_xact_lock_shared(resource + ((CASE WHEN shared THEN 2::bigint ELSE 1::bigint END)<<60));
    IF EXISTS (
        WITH RECURSIVE physical AS MATERIALIZED (
            SELECT pid,granted,mode,locktype,objsubid AS form_id,(classid::bigint<<32)|objid::bigint AS raw_lock
            FROM pg_locks WHERE pid IS NOT NULL AND (NOT granted OR locktype='advisory')
                AND (database IS NULL OR database=(SELECT oid FROM pg_database WHERE datname=current_database()))
        ), locks AS MATERIALIZED (
            SELECT pid,granted,mode='ExclusiveLock' AS ex,a_tx_wait_id(raw_lock,form_id) AS id
            FROM physical WHERE locktype='advisory'
        ), requests AS (
            SELECT pid,raw_lock-((CASE WHEN raw_lock>>60=5 THEN 1::bigint ELSE 2::bigint END)<<60) AS wanted,
                   raw_lock>>60=5 AS ex
            FROM physical WHERE granted AND mode='ShareLock' AND locktype='advisory'
                AND form_id=1 AND raw_lock>>60 IN (5,6)
        ), edges AS (
            SELECT w.pid AS waiter,h.pid AS holder FROM requests w JOIN locks h ON h.id=w.wanted
            WHERE w.pid<>h.pid AND (w.ex OR h.ex) AND (h.granted OR w.pid=pg_backend_pid())
              AND NOT EXISTS (SELECT FROM locks own WHERE own.pid=w.pid AND own.id=w.wanted
                  AND own.granted AND (own.ex OR NOT w.ex))
            UNION
            -- Include existing waits on relations, tuples, transactions
            -- and earlier incompatible waiters in PostgreSQL's lock queue.
            SELECT pid,unnest(pg_blocking_pids(pid)) FROM physical WHERE NOT granted
        ), blockers(blocker) AS (
            SELECT holder FROM edges WHERE waiter=pg_backend_pid()
            UNION SELECT e.holder FROM blockers b JOIN edges e ON e.waiter=b.blocker
        )
        SELECT FROM blockers WHERE blocker=pg_backend_pid()
    ) THEN
        RAISE EXCEPTION 'Concurrent change outside the ordered lock set. Retry the whole transaction.'
            USING ERRCODE='40001',DETAIL=format('Lock cycle, class %s, mode %s.',
                (resource>>52)-1024,CASE WHEN shared THEN 'S' ELSE 'X' END);
    END IF;
END $$;

CREATE OR REPLACE FUNCTION a_tx_lock(resource bigint, shared boolean DEFAULT false)
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
    IF resource IS NULL OR shared IS NULL THEN RAISE EXCEPTION 'Missing transaction lock identity'; END IF;
    IF (CASE WHEN shared THEN pg_try_advisory_xact_lock_shared(resource)
            ELSE pg_try_advisory_xact_lock(resource) END) THEN RETURN; END IF;
    PERFORM a_tx_wait(resource,1,shared);
    IF shared THEN PERFORM pg_advisory_xact_lock_shared(resource);
    ELSE PERFORM pg_advisory_xact_lock(resource); END IF;
END $$;

CREATE OR REPLACE FUNCTION a_tx_lock_pair(ns integer,k integer,shared boolean DEFAULT false)
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
    IF ns IS NULL OR k IS NULL OR shared IS NULL THEN RAISE EXCEPTION 'Missing data lock identity'; END IF;
    IF (CASE WHEN shared THEN pg_try_advisory_xact_lock_shared(ns,k)
            ELSE pg_try_advisory_xact_lock(ns,k) END) THEN RETURN; END IF;
    PERFORM a_tx_wait((ns::bigint<<32)|(k::bigint & 4294967295),2,shared);
    IF shared THEN PERFORM pg_advisory_xact_lock_shared(ns,k);
    ELSE PERFORM pg_advisory_xact_lock(ns,k); END IF;
END $$;
REVOKE ALL ON FUNCTION a_tx_wait_id(bigint,integer),a_tx_wait(bigint,integer,boolean),
    a_tx_lock_pair(integer,integer,boolean) FROM PUBLIC,r1_runtime;

CREATE OR REPLACE FUNCTION a_tx_locks(exclusive_ids bigint[], shared_ids bigint[] DEFAULT '{}')
RETURNS void LANGUAGE plpgsql AS $$
DECLARE r record;
BEGIN
    IF coalesce(cardinality(exclusive_ids),0)=0 THEN
        IF coalesce(cardinality(shared_ids),0)=0 THEN RETURN; END IF;
        IF cardinality(shared_ids)=1 THEN
            PERFORM a_tx_lock(shared_ids[array_lower(shared_ids,1)],true);
            RETURN;
        END IF;
    ELSIF cardinality(exclusive_ids)=1 AND coalesce(cardinality(shared_ids),0)=0 THEN
        PERFORM a_tx_lock(exclusive_ids[array_lower(exclusive_ids,1)]);
        RETURN;
    END IF;
    FOR r IN SELECT id,bool_and(s) AS shared FROM (
        SELECT id,false AS s FROM unnest(exclusive_ids) id
        UNION ALL SELECT id,true FROM unnest(shared_ids) id
    ) locks GROUP BY id ORDER BY id LOOP
        PERFORM a_tx_lock(r.id,r.shared);
    END LOOP;
END $$;

-- A lock cannot make an old snapshot see a concurrent commit, and even
-- SELECT FOR UPDATE cannot see an absent/deleted key. Keep the last writer
-- of each such identity, including removals. Writers sharing a range (e.g.
-- different explicit codes) update independent seats, never a common row.
CREATE TABLE IF NOT EXISTS a_change_witness (
    resource bigint NOT NULL, seat integer NOT NULL, writer xid8 NOT NULL,
    PRIMARY KEY(resource,seat)
);
REVOKE ALL ON a_change_witness FROM PUBLIC,r1_runtime;

-- PG 18 backend ids are process slots. Include all possible live backends,
-- not just the currently active ones. The bound only changes on restart,
-- which also ends all transactions. Reject an unexpected layout.
CREATE OR REPLACE FUNCTION a_tx_last_seat() RETURNS integer LANGUAGE sql STABLE AS $$
    SELECT current_setting('max_connections')::integer+current_setting('max_worker_processes')::integer+
        current_setting('autovacuum_worker_slots')::integer+current_setting('max_wal_senders')::integer+32
$$;

CREATE OR REPLACE FUNCTION a_tx_seat() RETURNS integer LANGUAGE plpgsql STABLE AS $$
DECLARE slot integer;
BEGIN
    SELECT s INTO STRICT slot FROM pg_stat_get_backend_idset() s WHERE pg_stat_get_backend_pid(s)=pg_backend_pid();
    IF slot NOT BETWEEN 0 AND a_tx_last_seat() THEN RAISE EXCEPTION 'Unexpected backend slot'; END IF;
    RETURN slot;
END $$;
REVOKE ALL ON FUNCTION a_tx_seat() FROM PUBLIC,r1_runtime;

CREATE OR REPLACE FUNCTION a_tx_mark(resources bigint[], span boolean DEFAULT false)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE slot integer := -1;
BEGIN
    IF coalesce(cardinality(resources),0)=0 THEN RETURN; END IF;
    IF span THEN slot:=a_tx_seat(); END IF;
    INSERT INTO a_change_witness AS w(resource,seat,writer)
        SELECT DISTINCT id,slot,pg_current_xact_id() FROM unnest(resources) id ORDER BY 1
        ON CONFLICT (resource,seat) DO UPDATE SET writer=excluded.writer
            WHERE w.writer<>excluded.writer;
END $$;

CREATE OR REPLACE FUNCTION a_tx_check(resources bigint[], span boolean DEFAULT false)
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
    IF current_setting('transaction_isolation') NOT IN ('repeatable read','serializable')
        OR coalesce(cardinality(resources),0)=0 THEN RETURN; END IF;
    -- In a fixed snapshot ON CONFLICT checks visibility of the actual
    -- conflicting tuple, raising 40001 even for a previously absent key.
    -- Discard only the speculative probes for unused seats. No user code,
    -- persistent mutation or retry inside this subtransaction.
    BEGIN
        INSERT INTO a_change_witness(resource,seat,writer)
            SELECT id,s,pg_current_xact_id() FROM (SELECT DISTINCT id FROM unnest(resources) id) keys
            CROSS JOIN generate_series(CASE WHEN span THEN 0 ELSE -1 END,CASE WHEN span THEN a_tx_last_seat() ELSE -1 END) s
            ORDER BY id,s ON CONFLICT (resource,seat) DO NOTHING;
        IF FOUND THEN RAISE SQLSTATE 'P0X01'; END IF;
    EXCEPTION WHEN SQLSTATE 'P0X01' THEN NULL;
    END;
END $$;
REVOKE ALL ON FUNCTION a_tx_key(integer,text,jsonb),a_tx_lock(bigint,boolean),a_tx_locks(bigint[],bigint[]),
    a_tx_last_seat(),a_tx_mark(bigint[],boolean),a_tx_check(bigint[],boolean) FROM PUBLIC,r1_runtime;

-- Reserve the object exclusively and all known ancestors in shared mode
-- before the first physical row lock. Include a missing parent as well.
-- UNION terminates even on a historical cycle allowed by load mode.
CREATE OR REPLACE FUNCTION a_hierarchy_key(ref uuid) RETURNS bigint LANGUAGE sql STABLE STRICT AS $$
    SELECT a_tx_key(32,'hierarchy',to_jsonb(ref))
$$;
CREATE OR REPLACE FUNCTION a_hierarchy_keys(in_table text,parent_ref uuid) RETURNS bigint[] LANGUAGE plpgsql AS $$
DECLARE ids bigint[]; empty_bound constant uuid:='00000000-0000-0000-0000-00000000ffff';
BEGIN
    IF parent_ref IS NULL OR parent_ref<=empty_bound THEN RETURN '{}'; END IF;
    EXECUTE format('WITH RECURSIVE ancestors(ref) AS (
        SELECT $1::uuid UNION SELECT p."parent$"::uuid FROM %1$I.%2$I p JOIN ancestors a ON p."ref$"=a.ref
        WHERE p."parent$"::uuid > $2)
        SELECT array_agg(a_hierarchy_key(ref)) FROM ancestors',current_schema(),in_table)
        INTO ids USING parent_ref,empty_bound;
    RETURN ids;
END $$;
REVOKE ALL ON FUNCTION a_hierarchy_key(uuid),a_hierarchy_keys(text,uuid) FROM PUBLIC,r1_runtime;

-- A large OnConfigurationSaved backfill can exhaust the shared lock table.
-- The procedure setting only selects this path. Even if a caller sets it
-- independently, require the real, transaction-scoped publication fence.
-- A competing schema reader means we keep all normal per-key locks.
CREATE OR REPLACE FUNCTION a_tx_publication_exclusive() RETURNS boolean LANGUAGE plpgsql AS $$
BEGIN
    IF current_setting('r1.configuration_finalize',true) IS DISTINCT FROM current_schema()::text THEN RETURN false; END IF;
    RETURN pg_try_advisory_xact_lock(hashtext(current_database()),hashtext(current_schema()));
END $$;
REVOKE ALL ON FUNCTION a_tx_publication_exclusive() FROM PUBLIC,r1_runtime;

CREATE OR REPLACE PROCEDURE a_lock_register_recorder(in_type_id text, in_table name, in_recorder uuid, in_touch_guard boolean)
LANGUAGE plpgsql AS $$
BEGIN
    IF a_tx_publication_exclusive() THEN
        -- Also exclude direct set readers that do not enter through the Java host.
        EXECUTE format('LOCK TABLE %I.%I IN ACCESS EXCLUSIVE MODE',current_schema(),in_table);
    ELSE
        EXECUTE format('LOCK TABLE %I.%I IN ROW EXCLUSIVE MODE',current_schema(),in_table);
        PERFORM a_tx_lock_pair(hashtext(current_schema() || ':recorder:' || in_type_id),hashtext(in_recorder::text));
    END IF;
    IF in_touch_guard THEN
        INSERT INTO a_register_recorder_guard AS guard(register_id,recorder) VALUES(in_type_id,in_recorder)
            ON CONFLICT (register_id,recorder) DO UPDATE SET recorder=excluded.recorder
            WHERE guard.xmin <> pg_current_xact_id()::xid;
    END IF;
END $$;
REVOKE ALL ON PROCEDURE a_lock_register_recorder(text,name,uuid,boolean) FROM PUBLIC,r1_runtime;

CREATE OR REPLACE FUNCTION a_number_scope(in_scope text, in_row jsonb) RETURNS text
LANGUAGE sql IMMUTABLE STRICT AS $$
    SELECT CASE in_scope
        WHEN 'within_owner' THEN coalesce(nullif(in_row->>'owner$','')::uuid::text,'')
        WHEN 'within_parent' THEN
            CASE WHEN in_row ? 'owner$' THEN coalesce(nullif(in_row->>'owner$','')::uuid::text,'') || '|' ELSE '' END || coalesce(nullif(in_row->>'parent$','')::uuid::text,'')
        WHEN 'whole_catalog' THEN '' WHEN 'non_periodical' THEN ''
        ELSE to_char(date_trunc(in_scope,coalesce((in_row->>'date$')::timestamp,timestamp '0001-01-01')),'YYYY-MM-DD')
    END
$$;

-- Retire the old series/area fences on repeat publication. The old
-- a_number_scope_lock table may exist but is no longer a write target.
DROP FUNCTION IF EXISTS a_lock_number_scopes(text,text,text);
DROP FUNCTION IF EXISTS a_lock_number_series_for_handlers(text);

CREATE OR REPLACE FUNCTION a_number_area(series text, scope text)
RETURNS bigint LANGUAGE sql STABLE STRICT AS $$
    SELECT a_tx_key(70,'number-area',jsonb_build_array(series,scope))
$$;

-- Derive both lock keys and the projection from typed candidates/stored rows.
-- An empty value does not occupy a position, even when moving between areas.
CREATE OR REPLACE FUNCTION a_number_value(t text, ref uuid, series text, scope text, val jsonb)
RETURNS a_object_number LANGUAGE plpgsql IMMUTABLE STRICT AS $$
DECLARE n numeric; s text;
BEGIN
    CASE jsonb_typeof(val->'code$')
        WHEN 'number' THEN n:=nullif((val->>'code$')::numeric,0);
        WHEN 'string' THEN s:=nullif(rtrim(val->>'code$'),'');
        ELSE NULL;
    END CASE;
    IF n IS NULL AND s IS NULL THEN RETURN NULL; END IF;
    RETURN ROW(ref,t,series,scope,n,s)::a_object_number;
END $$;

CREATE OR REPLACE FUNCTION a_number_code(n a_object_number)
RETURNS bigint LANGUAGE sql STABLE STRICT AS $$
    SELECT a_tx_key(71,'number-code',jsonb_build_array(n.series_id,n.scope_key,n.code_num,n.code_text))
$$;

CREATE OR REPLACE FUNCTION a_lock_number_change(ref uuid, proposed a_object_number, store_value boolean)
RETURNS boolean LANGUAGE plpgsql AS $$
DECLARE prior a_object_number; areas bigint[]; codes bigint[];
BEGIN
    SELECT * INTO prior FROM a_object_number WHERE object_ref=ref;
    IF prior.object_ref IS NULL AND proposed.object_ref IS NULL OR prior IS NOT DISTINCT FROM proposed THEN
        RETURN false;
    END IF;
    SELECT array_agg(a_number_area(series_id,scope_key)),
           array_agg(a_number_code(val))
        INTO areas,codes FROM unnest(ARRAY[prior,proposed]) val WHERE object_ref IS NOT NULL;
    -- Explicit changes share an area and exclude only the exact old/new
    -- values, including releases and load-mode changes. Automatic allocation
    -- holds the entire affected area exclusively until transaction end.
    PERFORM a_tx_locks(codes,areas);
    IF store_value THEN
        PERFORM a_tx_mark(codes);
        PERFORM a_tx_mark(areas,true);
    ELSE
        PERFORM a_tx_check(codes);
    END IF;
    RETURN true;
END $$;
REVOKE ALL ON FUNCTION a_number_area(text,text),a_number_code(a_object_number),a_number_value(text,uuid,text,text,jsonb),
    a_lock_number_change(uuid,a_object_number,boolean) FROM PUBLIC,r1_runtime;

CREATE OR REPLACE PROCEDURE a_sync_stored_object_number(IN in_type text, IN in_ref uuid, IN in_row jsonb)
LANGUAGE plpgsql AS $$
DECLARE policy record; actual a_object_number;
BEGIN
    SELECT numbering_series_id,numbering_scope,auto_numbering,check_unique INTO STRICT policy FROM a_type_map WHERE id=in_type;
    IF policy.numbering_scope IS NULL OR NOT (policy.auto_numbering OR policy.check_unique) THEN RETURN; END IF;
    actual:=a_number_value(in_type,in_ref,policy.numbering_series_id,a_number_scope(policy.numbering_scope,in_row),in_row);
    IF NOT a_lock_number_change(in_ref,actual,true) THEN RETURN; END IF;
    IF actual.object_ref IS NULL THEN
        DELETE FROM a_object_number WHERE object_ref=in_ref;
    ELSE
        INSERT INTO a_object_number(object_ref,type_id,series_id,scope_key,code_num,code_text)
            VALUES(in_ref,in_type,actual.series_id,actual.scope_key,actual.code_num,actual.code_text)
        ON CONFLICT(object_ref) DO UPDATE SET series_id=excluded.series_id,scope_key=excluded.scope_key,
            code_num=excluded.code_num,code_text=excluded.code_text;
    END IF;
END $$;
REVOKE ALL ON PROCEDURE a_sync_stored_object_number(text,uuid,jsonb) FROM PUBLIC,r1_runtime;

CREATE OR REPLACE PROCEDURE a_rebuild_object_numbers(IN in_type_id text DEFAULT NULL)
LANGUAGE plpgsql AS $$
DECLARE t record;
BEGIN
    FOR t IN SELECT type_name FROM a_type_map WHERE numbering_scope IS NOT NULL AND
        (in_type_id IS NULL OR id=in_type_id) ORDER BY type_name COLLATE "C" LOOP
        EXECUTE format('LOCK TABLE %I.%I IN SHARE ROW EXCLUSIVE MODE',current_schema(),t.type_name);
    END LOOP;
    DELETE FROM a_object_number WHERE in_type_id IS NULL OR type_id=in_type_id;
    FOR t IN SELECT tm.id,tm.type_name,tm.numbering_series_id,tm.numbering_scope,
            d.typbasetype IN ('text'::regtype,'varchar'::regtype) AS is_text
        FROM a_type_map tm JOIN pg_attribute f ON f.attrelid=tm.class_oid AND f.attname='code$' AND NOT f.attisdropped
        JOIN pg_type d ON d.oid=f.atttypid
        JOIN pg_class c ON c.oid=tm.class_oid
        WHERE tm.numbering_scope IS NOT NULL AND (tm.auto_numbering OR tm.check_unique) AND (in_type_id IS NULL OR tm.id=in_type_id)
          -- The first loop already excludes writers. A zero-page plain heap
          -- cannot contribute a number. Planning the SELECT opens every index.
          AND NOT (c.relkind='r' AND NOT c.relhassubclass AND c.relam=(SELECT oid FROM pg_am WHERE amname='heap')
                   AND pg_relation_size(c.oid)=0) LOOP
        EXECUTE format('INSERT INTO a_object_number(object_ref,type_id,series_id,scope_key,%I)
            SELECT r."ref$",$1,$2,a_number_scope($3,to_jsonb(r)),%s FROM %I.%I r WHERE %s',
            CASE WHEN t.is_text THEN 'code_text' ELSE 'code_num' END,
            CASE WHEN t.is_text THEN 'rtrim(r."code$")' ELSE 'r."code$"' END,current_schema(),t.type_name,
            CASE WHEN t.is_text THEN $expr$rtrim(r."code$") <> ''$expr$ ELSE 'r."code$" <> 0' END)
            USING t.id,t.numbering_series_id,t.numbering_scope;
    END LOOP;
END $$;
REVOKE ALL ON PROCEDURE a_rebuild_object_numbers(text) FROM PUBLIC,r1_runtime;

-- The preliminary traversal reserves an ordered set. Only the traversal
-- under the root lock defines the actual boundary for BeforeDelete.
CREATE OR REPLACE FUNCTION a_delete_cascade_refs(in_object_ref uuid)
RETURNS uuid[] LANGUAGE plpgsql AS $walk$
DECLARE
    cascade_allowed uuid[];
    bfs_frontier uuid[];
    bfs_next uuid[];
    bfs_found uuid[];
    bfs_type record;
    bfs_sub record;
BEGIN
    cascade_allowed := ARRAY[in_object_ref];
    bfs_frontier := ARRAY[in_object_ref];
    WHILE cardinality(bfs_frontier) > 0 LOOP
        bfs_next := '{}';
        FOR bfs_type IN
            SELECT tm.id, tm.type_name,
                   EXISTS (SELECT FROM a_type_field_map WHERE owner_id = tm.id AND field_id = '-6') AS is_hier,
                   array_agg(u) AS refs
            FROM unnest(bfs_frontier) u
            JOIN a_type_map tm ON tm.id = a_www_persistent_type_id(u) AND tm.t_typ = 't'
             AND tm.typ IN ('md_catalog', 'md_document', 'md_characteristic_type_plan', 'md_chart_of_accounts', 'md_exchange_plan')
            GROUP BY tm.id, tm.type_name
        LOOP
            IF bfs_type.is_hier THEN
                EXECUTE format(
                    'SELECT coalesce(array_agg("ref$"::uuid), ''{}''::uuid[]) FROM %I.%I WHERE "parent$" = ANY($1) AND NOT ("ref$"::uuid = ANY($2))',
                    current_schema(), bfs_type.type_name
                ) INTO bfs_found USING bfs_type.refs, cascade_allowed;
                IF cardinality(bfs_found) > 0 THEN
                    cascade_allowed := cascade_allowed || bfs_found;
                    bfs_next := bfs_next || bfs_found;
                END IF;
            END IF;
            FOR bfs_sub IN
                SELECT tm.type_name
                FROM a_type_map tm
                JOIN a_type_field_map fm ON fm.owner_id = tm.id AND fm.field_id = '-8' AND fm.field_name = 'owner$'
                JOIN a_type_map rt ON rt.id = fm.field_type_id
                WHERE tm.t_typ = 't' AND tm.id ~ '^1[0-9a-f]{4}$'
                  AND (rt.id = bfs_type.id OR bfs_type.id = ANY(rt.reference_type_ids))
            LOOP
                EXECUTE format(
                    'SELECT coalesce(array_agg("ref$"::uuid), ''{}''::uuid[]) FROM %I.%I WHERE "owner$" = ANY($1) AND NOT ("ref$"::uuid = ANY($2))',
                    current_schema(), bfs_sub.type_name
                ) INTO bfs_found USING bfs_type.refs, cascade_allowed;
                IF cardinality(bfs_found) > 0 THEN
                    cascade_allowed := cascade_allowed || bfs_found;
                    bfs_next := bfs_next || bfs_found;
                END IF;
            END LOOP;
        END LOOP;
        bfs_frontier := bfs_next;
    END LOOP;
    RETURN cascade_allowed;
END $walk$;

-- Use the same master fields for the pre-lock scan and for the deletion
-- itself, including the reference arm of a compound dimension.
CREATE OR REPLACE FUNCTION a_delete_master_registers(owners text[],many boolean)
RETURNS TABLE(id text,type_name text,match_sql text) LANGUAGE plpgsql STABLE AS $masters$
BEGIN
    RETURN QUERY
    SELECT tm.id,tm.type_name,string_agg(
        CASE
            WHEN fm.field_type_t_typ='c' THEN format('((target.%I).r)::uuid',fm.field_name) ||
                CASE WHEN many THEN ' = ANY($1)' ELSE ' = $1' END
            WHEN many THEN format('target.%I::uuid = ANY($1)',fm.field_name)
            ELSE format('target.%I = $1::%I.%I',fm.field_name,current_schema(),fm.field_type_name)
        END,' OR ' ORDER BY fm.attnum)
    FROM a_type_map tm JOIN a_type_field_map fm ON fm.owner_id=tm.id AND fm.field_typ='d' AND fm.is_master
    LEFT JOIN a_type_field_map rfm ON fm.field_type_t_typ='c' AND rfm.owner_id=fm.field_type_id AND rfm.field_name='r'
    JOIN a_type_map rt ON rt.id=CASE WHEN fm.field_type_t_typ='c' THEN rfm.field_type_id ELSE fm.field_type_id END
    WHERE tm.typ='md_independent_info_register' AND tm.t_typ='t' AND tm.id ~ '^1[0-9a-f]{4}$'
        AND fm.field_type_t_typ IN ('f','u','c') AND (rt.id=ANY(owners) OR rt.reference_type_ids && owners)
    GROUP BY tm.id,tm.type_name;
END $masters$;
REVOKE ALL ON FUNCTION a_delete_master_registers(text[],boolean) FROM PUBLIC,r1_runtime;

-- Reserve the known closure in transaction order, not recursion order.
-- A force can take queue keys without the object. An explicit data lock
-- can take the object pair alone. A load may have left duplicate codes.
-- The root owns the initial scan; recursion still verifies each actual
-- link, version and authorization before running an object's lifecycle.
CREATE OR REPLACE PROCEDURE a_reserve_delete_tree(refs uuid[])
LANGUAGE plpgsql AS $reserve$
DECLARE targets text[]; masters jsonb; master_ids text[]; recorders text[]; tab record; entries jsonb; batch jsonb;
    resources bigint[]; paths bigint[]; queues bigint[]; codes bigint[]; areas bigint[];
BEGIN
    WITH objects AS (
        SELECT a_www_persistent_type_id(r) AS id,jsonb_agg(jsonb_build_object('ref$',r)) AS vals
        FROM unnest(refs) r GROUP BY 1
    ) SELECT array_agg(id),jsonb_object_agg(id,vals) INTO targets,batch FROM objects;
    SELECT array_agg(id),jsonb_object_agg(id,match_sql) INTO master_ids,masters
        FROM a_delete_master_registers(targets,true);
    SELECT array_agg(t.id) INTO recorders
        FROM a_type_map t JOIN a_type_field_map f ON f.owner_id=t.id AND f.field_name='recorder$'
        JOIN a_type_map rt ON rt.id=f.field_type_id
        WHERE t.typ IN ('md_info_register','md_accumulation_register','md_turnover_register','md_accounting_register')
            AND t.t_typ='t' AND t.id ~ '^1[0-9a-f]{4}$' AND (rt.id=ANY(targets) OR rt.reference_type_ids && targets);
    CALL a_exchange_targets(targets||master_ids||recorders);
    IF cardinality(refs)=1 AND masters IS NULL AND recorders IS NULL THEN
        PERFORM a_tx_lock(a_tx_key(25,'master',to_jsonb(refs[1])));
        RETURN;
    END IF;
    PERFORM a_tx_locks(ARRAY(SELECT a_tx_key(25,'master',to_jsonb(r)) FROM unnest(refs) r));

    -- A local master delete and a packet may see different orders of
    -- the same groups. The master reservation excludes incoming references.
    FOR tab IN SELECT t.id,t.class_oid::regclass AS rel FROM a_type_map t WHERE masters ? t.id LOOP
        EXECUTE format('SELECT jsonb_agg(to_jsonb(target)) FROM %s target WHERE %s',tab.rel,masters->>tab.id)
            INTO entries USING refs;
        IF entries IS NOT NULL THEN batch:=batch||jsonb_build_object(tab.id,entries); END IF;
    END LOOP;
    SELECT array_agg(a_hierarchy_key(r)) INTO paths FROM unnest(refs) r
        WHERE a_www_persistent_type_id(r) IN (SELECT owner_id FROM a_type_field_map WHERE field_id='-6');
    SELECT array_agg(a_exchange_data_key(s.id,CASE WHEN t.typ='md_independent_info_register'
            THEN a_exchange_key_of(s.id,v) ELSE jsonb_build_object('-1',v->'ref$') END))
        INTO resources FROM jsonb_each(batch) s(id,vals) JOIN a_type_map t ON t.id=s.id
        CROSS JOIN LATERAL jsonb_array_elements(s.vals) v
        WHERE t.typ='md_document' OR s.id IN (SELECT target_type_id FROM a_exchange_plan_content);
    PERFORM a_tx_locks(resources);

    -- Only after all documents have been reserved can their sets be
    -- enumerated. The ordinary writer pins the same document first.
    FOR tab IN SELECT t.id,t.class_oid::regclass AS rel FROM a_type_map t WHERE t.id=ANY(recorders) LOOP
        EXECUTE format('SELECT jsonb_agg(to_jsonb(r)) FROM %s r WHERE r."recorder$"::uuid = ANY($1)',tab.rel)
            INTO entries USING refs;
        IF entries IS NOT NULL THEN batch:=batch||jsonb_build_object(tab.id,entries); END IF;
    END LOOP;
    SELECT array_agg(a_exchange_data_key(s.id,jsonb_build_object('-14',v->'recorder$'))) INTO resources
        FROM jsonb_each(batch) s(id,vals) CROSS JOIN LATERAL jsonb_array_elements(s.vals) v
        WHERE s.id=ANY(recorders);
    PERFORM a_tx_locks(resources||paths);
    WITH addressed AS MATERIALIZED (
        SELECT DISTINCT s.id,a_exchange_key_of(s.id,v) AS k
        FROM jsonb_each(batch) s(id,vals) CROSS JOIN LATERAL jsonb_array_elements(s.vals) v
        WHERE s.id IN (SELECT target_type_id FROM a_exchange_plan_content)
    ) SELECT array_agg(a_exchange_queue_key(p.plan_type_id,p.node_ref,d.id,d.k)) INTO queues
        FROM addressed d JOIN a_exchange_plan_content c ON c.target_type_id=d.id
        JOIN a_exchange_peer p USING(plan_type_id) WHERE p.state<>'retired';
    PERFORM a_tx_locks(queues);
    SELECT array_agg(a_tx_key(38,'logical:'||s.id,a_exchange_logical_key(s.id,v))) INTO resources
        FROM jsonb_each(batch) s(id,vals) JOIN a_type_map t ON t.id=s.id
        CROSS JOIN LATERAL jsonb_array_elements(s.vals) v
        WHERE t.typ='md_info_register' AND t.register_periodicity<>'recorder_position';
    PERFORM a_tx_locks(resources);
    CALL a_reserve_storage_writes(batch);

    SELECT array_agg(a_number_code(n)),array_agg(a_number_area(n.series_id,n.scope_key))
        INTO codes,areas FROM a_object_number n WHERE n.object_ref=ANY(refs);
    PERFORM a_tx_locks(codes,areas);
END $reserve$;
REVOKE ALL ON FUNCTION a_delete_cascade_refs(uuid) FROM PUBLIC,r1_runtime;
REVOKE ALL ON PROCEDURE a_reserve_delete_tree(uuid[]) FROM PUBLIC,r1_runtime;

-- Typed deletion uses the same trusted platform role as object save. Business
-- authorization belongs to BeforeDelete, never to a new DELETE RLS policy.
DROP PROCEDURE IF EXISTS a_delete_obj_node CASCADE;
CREATE PROCEDURE a_delete_obj_node(
    IN ctx a_ctx,
    INOUT result a_result,
    IN in_type_id text,
    IN in_object_ref uuid,
    IN in_expected_version bigint,
    IN in_load_mode boolean,
    INOUT io_visited uuid[],
    INOUT io_audit jsonb,
    OUT out_deleted boolean,
    IN in_expected_owner uuid DEFAULT NULL,
    IN in_expected_parent uuid DEFAULT NULL,
    IN in_allowed_candidates jsonb DEFAULT NULL,
    IN in_cascade_allowed uuid[] DEFAULT NULL,
    IN in_scope_rel regclass DEFAULT NULL
) AS $delete_node$
DECLARE
    object_type record;
    actual_version bigint;
    actual_owner uuid;
    actual_parent uuid;
    old_name name;
    old_rel regclass;
    old_snapshot jsonb;
    checked_snapshot jsonb;
    hierarchical boolean;
    has_kind boolean;
    delete_ctx a_delete_ctx;
    handler text;
    affected bigint;
    presentation text;
    register_type record;
    recorder_regs jsonb := '[]'::jsonb;
    recorder_check jsonb;
    register_result jsonb;
    has_movements boolean;
    master_reg record;
    master_reg_ids text[] := '{}';
    master_regs jsonb := '[]'::jsonb;
    master_check jsonb;
    has_master_rows boolean;
    master_key_ids text[];
    master_order_sql text;
    master_delete_rows jsonb;
    sub_type record;
    sub_types jsonb := '[]'::jsonb;
    sub_check jsonb;
    has_residual_dep boolean;
    child_refs uuid[];
    child_ref uuid;
    child_deleted boolean;
    cascade_allowed uuid[] := in_cascade_allowed;
    reserved_tree uuid[];
    scope_expected_version bigint;
BEGIN
    out_deleted := false;
    IF result.failed OR in_object_ref = ANY(io_visited) THEN RETURN; END IF;
    IF in_allowed_candidates IS NOT NULL AND NOT (in_allowed_candidates ? in_object_ref::text) THEN
        CALL a_log_error(result.msg, result.failed, 'Cascade deletion reached an object outside the confirmed marked set');
        RETURN;
    END IF;
    IF in_scope_rel IS NOT NULL THEN
        EXECUTE format('SELECT version FROM %s WHERE ref = $1', in_scope_rel)
            INTO scope_expected_version USING in_object_ref;
        GET DIAGNOSTICS affected = ROW_COUNT;
        IF affected = 0 THEN
            CALL a_log_error(result.msg, result.failed, 'Cascade deletion reached an object outside the confirmed marked set');
            RETURN;
        END IF;
    END IF;
    SELECT tm.* INTO STRICT object_type FROM a_type_map tm
    WHERE tm.id = in_type_id AND tm.t_typ = 't'
      AND tm.typ IN ('md_catalog', 'md_document', 'md_characteristic_type_plan', 'md_chart_of_accounts', 'md_exchange_plan')
      AND tm.id <> '1f830';
    IF cardinality(object_type.before_delete) = 0 THEN
        CALL a_log_error(result.msg, result.failed, 'Deletion requires a BeforeDelete authorization handler');
        RETURN;
    END IF;
    SELECT EXISTS (SELECT FROM a_type_field_map WHERE owner_id = object_type.id AND field_id = '-6') INTO hierarchical;
    -- Master reservations precede every data key that can lead to a
    -- dependent group. Node administration must pin its addresses first.
    IF NOT in_load_mode AND object_type.typ<>'md_exchange_plan' THEN
        IF in_allowed_candidates IS NULL AND cascade_allowed IS NULL THEN
            reserved_tree:=a_delete_cascade_refs(in_object_ref);
            CALL a_reserve_delete_tree(reserved_tree);
        ELSE
            PERFORM a_tx_lock(a_tx_key(25,'master',to_jsonb(in_object_ref)));
        END IF;
    END IF;
    CALL a_exchange_object(object_type.id,in_object_ref,in_load_mode,true);
    IF object_type.typ IN ('md_chart_of_accounts','md_characteristic_type_plan') THEN
        CALL a_accounting_lock_dependencies(object_type.id,false);
    END IF;
    IF hierarchical THEN PERFORM a_tx_lock(a_hierarchy_key(in_object_ref)); END IF;
    CALL a_lock_written_object(object_type.id, in_object_ref);
    IF object_type.typ='md_exchange_plan' THEN
        PERFORM a_tx_lock(a_tx_key(25,'master',to_jsonb(in_object_ref)));
    END IF;
    -- Lock before capturing the authoritative old state. Concurrent update/delete
    -- cannot change it between the permission check, handlers and final CAS.
    IF in_expected_owner IS NOT NULL THEN
        EXECUTE format('SELECT "version$", "owner$"::uuid FROM %I.%I WHERE "ref$" = $1 FOR UPDATE',
            current_schema(), object_type.type_name) INTO actual_version, actual_owner USING in_object_ref;
    ELSIF in_expected_parent IS NOT NULL THEN
        EXECUTE format('SELECT "version$", "parent$"::uuid FROM %I.%I WHERE "ref$" = $1 FOR UPDATE',
            current_schema(), object_type.type_name) INTO actual_version, actual_parent USING in_object_ref;
    ELSE
        EXECUTE format('SELECT "version$" FROM %I.%I WHERE "ref$" = $1 FOR UPDATE',
            current_schema(), object_type.type_name) INTO actual_version USING in_object_ref;
    END IF;
    GET DIAGNOSTICS affected = ROW_COUNT;
    IF affected = 0 THEN
        RETURN; -- An already removed identity is an idempotent no-op.
    END IF;
    IF in_expected_owner IS NOT NULL AND actual_owner IS DISTINCT FROM in_expected_owner THEN
        RETURN; -- Subordinate moved to another owner before locking.
    END IF;
    IF in_expected_parent IS NOT NULL AND actual_parent IS DISTINCT FROM in_expected_parent THEN
        RETURN; -- Hierarchical child moved to another parent before locking.
    END IF;
    io_visited := array_append(io_visited, in_object_ref);
    IF hierarchical AND NOT in_load_mode AND current_setting('transaction_isolation') IN ('repeatable read', 'serializable') THEN
        INSERT INTO a_hierarchy_membership(parent, slot) SELECT in_object_ref, s FROM generate_series(0, a_tx_last_seat()) s
            ON CONFLICT (parent, slot) DO UPDATE SET slot = excluded.slot;
    END IF;
    IF NOT in_load_mode AND current_setting('transaction_isolation') IN ('repeatable read', 'serializable')
       AND EXISTS (
           SELECT FROM a_type_field_map fm
           JOIN a_type_map rt ON rt.id = fm.field_type_id
           WHERE fm.field_id = '-8' AND fm.field_name = 'owner$'
             AND (rt.id = object_type.id OR object_type.id = ANY(rt.reference_type_ids))
       )
    THEN
        INSERT INTO a_owner_membership(owner, slot) SELECT in_object_ref, s FROM generate_series(0, a_tx_last_seat()) s
            ON CONFLICT (owner, slot) DO UPDATE SET slot = excluded.slot;
    END IF;
    old_name := ('a_delete_old_' || replace(gen_random_uuid()::text, '-', ''))::name;
    EXECUTE format('CREATE TEMP TABLE %I ON COMMIT DROP AS SELECT * FROM %I.%I WHERE "ref$" = $1',
        old_name, current_schema(), object_type.type_name) USING in_object_ref;
    old_rel := format('pg_temp.%I', old_name)::regclass;
    EXECUTE format('SELECT jsonb_agg(to_jsonb(r)) FROM %s r', old_rel) INTO old_snapshot;
    IF object_type.auto_numbering OR object_type.check_unique THEN
        PERFORM a_lock_number_change(in_object_ref,NULL,false);
    END IF;
    IF coalesce(old_snapshot -> 0 ->> 'predefined_name$', '') <> '' AND NOT
       (in_load_mode IS TRUE AND object_type.typ='md_exchange_plan' AND
        EXISTS (SELECT FROM a_exchange_plan_binding WHERE plan_type_id=object_type.id AND this_node=in_object_ref)) THEN
        CALL a_log_error(result.msg, result.failed, 'Predefined objects cannot be deleted');
    ELSIF in_allowed_candidates IS NOT NULL AND (
        actual_version IS DISTINCT FROM (in_allowed_candidates ->> in_object_ref::text)::bigint
        OR (old_snapshot -> 0 ->> 'is_deleted$')::boolean IS DISTINCT FROM true
    ) THEN
        CALL a_log_error(result.msg, result.failed, 'A marked member of the cycle changed');
    ELSIF in_scope_rel IS NOT NULL AND (
        actual_version IS DISTINCT FROM scope_expected_version
        OR (old_snapshot -> 0 ->> 'is_deleted$')::boolean IS DISTINCT FROM true
    ) THEN
        CALL a_log_error(result.msg, result.failed, 'A selected marked object changed before nested deletion');
    ELSIF in_expected_version IS NOT NULL AND actual_version IS DISTINCT FROM in_expected_version THEN
        CALL a_log_error(result.msg, result.failed, 'Object was changed by another session. Reload or cancel.');
    END IF;
    IF result.failed THEN
        EXECUTE format('DROP TABLE IF EXISTS %s', old_rel);
        RETURN;
    END IF;
    EXECUTE format('SELECT %1$I.presentation(jsonb_populate_record(NULL::%1$I.%2$I, to_jsonb(r)))::text FROM %3$s r',
        current_schema(), object_type.type_name, old_rel) INTO presentation;
    IF NOT in_load_mode AND in_allowed_candidates IS NULL AND cascade_allowed IS NULL THEN
        -- Capture the complete initial cascade subtree once at the root after taking
        -- root locks and before any BeforeDelete handler runs. Any node created later
        -- in any branch (visited or unvisited) is excluded from recursion and rejected
        -- atomically by the post-cascade residual dependency check.
        cascade_allowed := a_delete_cascade_refs(in_object_ref);
        IF reserved_tree IS NOT NULL AND NOT (cascade_allowed <@ reserved_tree) THEN
            CALL a_reserve_delete_tree(cascade_allowed);
        END IF;
    END IF;
    CALL a_exchange_begin_scope(ctx,object_type.id,in_load_mode,jsonb_build_object('-1',in_object_ref));
    IF object_type.typ='md_exchange_plan' THEN
        CALL a_exchange_retire_node(object_type.id,in_object_ref,false,in_load_mode);
        IF NOT a_exchange_node_clearance(ctx,object_type.id,in_object_ref,in_load_mode) THEN RAISE EXCEPTION 'exchange_node_access'; END IF;
    END IF;
    delete_ctx := (object_type.id, in_object_ref, actual_version, old_rel, in_load_mode)::a_delete_ctx;
    FOREACH handler IN ARRAY object_type.before_delete LOOP
        EXECUTE format('SELECT * FROM %I.a_before_delete_trigger_dispatch($1,$2,$3,$4)', current_schema())
            INTO STRICT result USING handler, ctx, result, delete_ctx;
        EXECUTE format('SELECT jsonb_agg(to_jsonb(r)) FROM %s r', old_rel) INTO checked_snapshot;
        IF checked_snapshot IS DISTINCT FROM old_snapshot THEN
            RAISE EXCEPTION 'BeforeDelete changed the old snapshot: %', handler;
        END IF;
        IF result.failed THEN
            EXECUTE format('DROP TABLE IF EXISTS %s', old_rel);
            RETURN;
        END IF;
    END LOOP;

    IF NOT in_load_mode OR object_type.typ='md_exchange_plan' THEN
        IF object_type.typ='md_exchange_plan' AND NOT a_exchange_node_clearance(ctx,object_type.id,in_object_ref,in_load_mode)
        THEN RAISE EXCEPTION 'exchange_node_access'; END IF;
        -- Clear independent information registers whose master dimension references this object.
        FOR master_reg IN SELECT * FROM a_delete_master_registers(ARRAY[object_type.id],false) ORDER BY id
        LOOP
            master_reg_ids := array_append(master_reg_ids, master_reg.id);
            master_regs := master_regs || jsonb_build_array(jsonb_build_object(
                'id', master_reg.id, 'type_name', master_reg.type_name, 'match_sql', master_reg.match_sql));
            IF current_setting('transaction_isolation') IN ('repeatable read', 'serializable') THEN
                INSERT INTO a_register_master_guard(register_id, master_ref, slot)
                SELECT master_reg.id, in_object_ref, s FROM generate_series(0, a_tx_last_seat()) s
                ON CONFLICT (register_id, master_ref, slot) DO UPDATE SET slot = excluded.slot;
            END IF;
            SELECT array_agg(field_id ORDER BY (field_id = '-13') DESC, attnum),
                   string_agg(format('target.%I', field_name), ', ' ORDER BY (field_id = '-13') DESC, attnum)
              INTO master_key_ids, master_order_sql
              FROM a_type_field_map
             WHERE owner_id = master_reg.id AND (field_typ = 'd' OR field_id = '-13');
            EXECUTE format(
                'SELECT coalesce(jsonb_agg(key_json ORDER BY row_ord), ''[]''::jsonb) FROM (' ||
                '  SELECT row_number() OVER (ORDER BY %1$s) AS row_ord, ' ||
                '         (SELECT jsonb_object_agg(e.key, e.value) FROM jsonb_each(%2$s) e WHERE e.key = ANY($2)) AS key_json ' ||
                '  FROM %3$I.%4$I AS target WHERE (%5$s)' ||
                ') s',
                master_order_sql,
                a_conf_full_json_expr(master_reg.id, 'target', false),
                current_schema(), master_reg.type_name, master_reg.match_sql
            ) INTO master_delete_rows USING in_object_ref, master_key_ids;
            IF jsonb_array_length(master_delete_rows) > 0 THEN
                CALL a_call_json_info_register(ctx, result, master_reg.id, 'delete', master_delete_rows, '{}'::jsonb, register_result, NULL, in_load_mode);
                IF result.failed THEN
                    EXECUTE format('DROP TABLE IF EXISTS %s', old_rel);
                    RETURN;
                END IF;
            END IF;
        END LOOP;

        -- Cascade to hierarchical children bounded by the root's initial cascade_allowed
        -- set (top-down BeforeDelete, cycle-safe via io_visited). Any child added during
        -- handler execution is caught and refused by the residual check below.
        IF hierarchical THEN
            SELECT EXISTS (SELECT FROM a_type_field_map WHERE owner_id = object_type.id AND field_id = '-7') INTO has_kind;
            IF cascade_allowed IS NOT NULL THEN
                EXECUTE format(
                    'SELECT coalesce(array_agg("ref$"::uuid ORDER BY %s "ref$"), ''{}''::uuid[]) FROM %I.%I WHERE "parent$" = $1 AND NOT ("ref$"::uuid = ANY($2)) AND "ref$"::uuid = ANY($3)',
                    CASE WHEN has_kind THEN '"is_group$" DESC, ' ELSE '' END,
                    current_schema(), object_type.type_name
                ) INTO child_refs USING in_object_ref, io_visited, cascade_allowed;
            ELSE
                EXECUTE format(
                    'SELECT coalesce(array_agg("ref$"::uuid ORDER BY %s "ref$"), ''{}''::uuid[]) FROM %I.%I WHERE "parent$" = $1 AND NOT ("ref$"::uuid = ANY($2))',
                    CASE WHEN has_kind THEN '"is_group$" DESC, ' ELSE '' END,
                    current_schema(), object_type.type_name
                ) INTO child_refs USING in_object_ref, io_visited;
            END IF;
            FOREACH child_ref IN ARRAY child_refs LOOP
                IF child_ref = ANY(io_visited) THEN CONTINUE; END IF;
                CALL a_delete_obj_node(ctx, result, object_type.id, child_ref, NULL, false, io_visited, io_audit, child_deleted, NULL, in_object_ref, in_allowed_candidates, cascade_allowed, in_scope_rel);
                IF result.failed THEN
                    EXECUTE format('DROP TABLE IF EXISTS %s', old_rel);
                    RETURN;
                END IF;
            END LOOP;
        END IF;

        -- Cascade to subordinate catalogs referencing this object in owner$ (single-ref and union)
        -- bounded by the root's initial cascade_allowed set.
        FOR sub_type IN
            SELECT tm.id, tm.type_name, fm.field_type_name,
                   EXISTS (SELECT FROM a_type_field_map kf WHERE kf.owner_id = tm.id AND kf.field_id = '-7') AS has_kind,
                   EXISTS (SELECT FROM a_type_field_map pf WHERE pf.owner_id = tm.id AND pf.field_id = '-6') AS has_parent
            FROM a_type_map tm
            JOIN a_type_field_map fm ON fm.owner_id = tm.id AND fm.field_id = '-8' AND fm.field_name = 'owner$'
            JOIN a_type_map rt ON rt.id = fm.field_type_id
            WHERE tm.t_typ = 't' AND tm.id ~ '^1[0-9a-f]{4}$'
              AND (rt.id = object_type.id OR object_type.id = ANY(rt.reference_type_ids))
            ORDER BY tm.id
        LOOP
            sub_types := sub_types || jsonb_build_array(jsonb_build_object(
                'type_name', sub_type.type_name, 'field_type_name', sub_type.field_type_name));
            IF cascade_allowed IS NOT NULL THEN
                EXECUTE format(
                    'SELECT coalesce(array_agg("ref$"::uuid ORDER BY %s "ref$"), ''{}''::uuid[]) FROM %I.%I WHERE "owner$" = $1::%I.%I AND NOT ("ref$"::uuid = ANY($2)) AND "ref$"::uuid = ANY($3)',
                    CASE
                        WHEN sub_type.has_parent AND sub_type.has_kind THEN '("parent$"::uuid <= ''00000000-0000-0000-0000-00000000ffff''::uuid) DESC, "is_group$" DESC, '
                        WHEN sub_type.has_parent THEN '("parent$"::uuid <= ''00000000-0000-0000-0000-00000000ffff''::uuid) DESC, '
                        WHEN sub_type.has_kind THEN '"is_group$" DESC, '
                        ELSE ''
                    END,
                    current_schema(), sub_type.type_name, current_schema(), sub_type.field_type_name
                ) INTO child_refs USING in_object_ref, io_visited, cascade_allowed;
            ELSE
                EXECUTE format(
                    'SELECT coalesce(array_agg("ref$"::uuid ORDER BY %s "ref$"), ''{}''::uuid[]) FROM %I.%I WHERE "owner$" = $1::%I.%I AND NOT ("ref$"::uuid = ANY($2))',
                    CASE
                        WHEN sub_type.has_parent AND sub_type.has_kind THEN '("parent$"::uuid <= ''00000000-0000-0000-0000-00000000ffff''::uuid) DESC, "is_group$" DESC, '
                        WHEN sub_type.has_parent THEN '("parent$"::uuid <= ''00000000-0000-0000-0000-00000000ffff''::uuid) DESC, '
                        WHEN sub_type.has_kind THEN '"is_group$" DESC, '
                        ELSE ''
                    END,
                    current_schema(), sub_type.type_name, current_schema(), sub_type.field_type_name
                ) INTO child_refs USING in_object_ref, io_visited;
            END IF;
            FOREACH child_ref IN ARRAY child_refs LOOP
                IF child_ref = ANY(io_visited) THEN CONTINUE; END IF;
                CALL a_delete_obj_node(ctx, result, sub_type.id, child_ref, NULL, false, io_visited, io_audit, child_deleted, in_object_ref, NULL, in_allowed_candidates, cascade_allowed, in_scope_rel);
                IF result.failed THEN
                    EXECUTE format('DROP TABLE IF EXISTS %s', old_rel);
                    RETURN;
                END IF;
            END LOOP;
        END LOOP;

        -- A child, subordinate, or register handler may have created a new dependency
        -- on an already-traversed branch (parent$, earlier subordinate owner$, or
        -- master$ register) while the owner/parent row was still present. Refuse
        -- atomically rather than looping unboundedly or leaving orphans behind.
        IF hierarchical THEN
            EXECUTE format(
                'SELECT EXISTS (SELECT FROM %I.%I WHERE "parent$" = $1 AND NOT ("ref$"::uuid = ANY($2)))',
                current_schema(), object_type.type_name
            ) INTO has_residual_dep USING in_object_ref, io_visited;
            IF has_residual_dep THEN
                CALL a_log_error(result.msg, result.failed, 'A deletion handler created or retained a hierarchical child dependency');
                EXECUTE format('DROP TABLE IF EXISTS %s', old_rel);
                RETURN;
            END IF;
        END IF;
        FOR sub_check IN SELECT value FROM jsonb_array_elements(sub_types) LOOP
            EXECUTE format(
                'SELECT EXISTS (SELECT FROM %I.%I WHERE "owner$" = $1::%I.%I AND NOT ("ref$"::uuid = ANY($2)))',
                current_schema(), sub_check ->> 'type_name', current_schema(), sub_check ->> 'field_type_name'
            ) INTO has_residual_dep USING in_object_ref, io_visited;
            IF has_residual_dep THEN
                CALL a_log_error(result.msg, result.failed, 'A deletion handler created or retained a subordinate object dependency');
                EXECUTE format('DROP TABLE IF EXISTS %s', old_rel);
                RETURN;
            END IF;
        END LOOP;
        FOR master_check IN SELECT value FROM jsonb_array_elements(master_regs) LOOP
            EXECUTE format('SELECT EXISTS (SELECT FROM %I.%I AS target WHERE (%s))',
                current_schema(), master_check ->> 'type_name', master_check ->> 'match_sql')
                INTO has_master_rows USING in_object_ref;
            IF has_master_rows THEN
                CALL a_log_error(result.msg, result.failed, 'A deletion handler created or retained a master register dependency');
                EXECUTE format('DROP TABLE IF EXISTS %s', old_rel);
                RETURN;
            END IF;
        END LOOP;
    END IF;

    -- Marked deletion checks references against its confirmed candidate
    -- set. A direct deletion may leave unrelated referring rows in place.
    IF object_type.typ='md_exchange_plan' AND
       (NOT a_exchange_deletable(object_type.id,in_object_ref,in_load_mode) OR
        in_allowed_candidates IS NOT NULL AND EXISTS (SELECT FROM a_find_references(ARRAY[in_object_ref]) h
            WHERE h.blocks_deletion AND h.source_ref IS DISTINCT FROM in_object_ref
                AND NOT coalesce(in_allowed_candidates ? h.source_ref::text,false)))
    THEN
        CALL a_log_error(result.msg, result.failed, 'exchange_node_in_use');
        EXECUTE format('DROP TABLE IF EXISTS %s', old_rel);
        RETURN;
    END IF;
    EXECUTE format('DELETE FROM %I.%I WHERE "ref$" = $1 AND "version$" = $2',
        current_schema(), object_type.type_name) USING in_object_ref, actual_version;
    GET DIAGNOSTICS affected = ROW_COUNT;
    IF affected <> 1 THEN
        CALL a_log_error(result.msg, result.failed, 'A deletion handler changed or removed the object during deletion');
        EXECUTE format('DROP TABLE IF EXISTS %s', old_rel);
        RETURN;
    END IF;
    IF object_type.typ='md_exchange_plan' THEN
        -- A nested write in OnDelete must no longer select the departed
        -- node. A later refusal rolls back retirement with the deletion.
        CALL a_exchange_retire_node(object_type.id,in_object_ref,true,in_load_mode);
    END IF;
    CALL a_sync_stored_object_number(object_type.id, in_object_ref, NULL);
    IF hierarchical THEN DELETE FROM a_hierarchy_membership WHERE parent = in_object_ref; END IF;
    DELETE FROM a_owner_membership WHERE owner = in_object_ref;
    IF cardinality(master_reg_ids) > 0 THEN
        DELETE FROM a_register_master_guard WHERE register_id = ANY(master_reg_ids) AND master_ref = in_object_ref;
    END IF;
    DELETE FROM a_blob WHERE owner = in_object_ref;
    IF object_type.typ = 'md_chart_of_accounts' THEN
        DELETE FROM a_accounting_account_ext_dim WHERE coa_type_id = object_type.id AND account_ref = in_object_ref;
        DELETE FROM a_accounting_account_meta WHERE coa_type_id = object_type.id AND account_ref = in_object_ref;
    END IF;
    IF object_type.typ IN ('md_chart_of_accounts','md_characteristic_type_plan') THEN
        CALL a_accounting_removed(object_type.id,in_object_ref);
    END IF;

    -- A trusted deletion concerns only the object. The sender may omit
    -- movements, send an empty set or replace that set independently.
    FOR register_type IN
        SELECT tm.id, tm.type_name, fm.field_type_name FROM a_type_map tm
        JOIN a_type_field_map fm ON fm.owner_id = tm.id AND fm.field_name = 'recorder$'
        JOIN a_type_map rt ON rt.id = fm.field_type_id
        WHERE in_load_mode IS NOT TRUE AND tm.typ IN ('md_info_register', 'md_accumulation_register', 'md_turnover_register', 'md_accounting_register')
          AND tm.t_typ = 't' AND tm.id ~ '^1[0-9a-f]{4}$' AND (rt.id = object_type.id OR object_type.id = ANY(rt.reference_type_ids))
        ORDER BY tm.id
    LOOP
        recorder_regs := recorder_regs || jsonb_build_array(jsonb_build_object(
            'type_name', register_type.type_name, 'field_type_name', register_type.field_type_name));
        -- Ordinary physical deletion writes an empty replacement for every
        -- recorder register, even if it had no rows. The set writer takes
        -- the recorder lock and runs its own handlers and registrations.
        CALL a_call_json_register_set(ctx, result, register_type.id, 'replace', in_object_ref, '[]'::jsonb, register_result, NULL, in_load_mode);
        IF result.failed THEN
            EXECUTE format('DROP TABLE IF EXISTS %s', old_rel);
            RETURN;
        END IF;
        IF register_result <> '[]'::jsonb THEN
            CALL a_log_error(result.msg, result.failed, 'Register BeforeWrite cannot leave movements for a deleted recorder');
            EXECUTE format('DROP TABLE IF EXISTS %s', old_rel);
            RETURN;
        END IF;
        DELETE FROM a_register_recorder_guard WHERE register_id = register_type.id AND recorder = in_object_ref;
    END LOOP;
    FOREACH handler IN ARRAY object_type.on_delete LOOP
        EXECUTE format('SELECT * FROM %I.a_on_delete_trigger_dispatch($1,$2,$3,$4)', current_schema())
            INTO STRICT result USING handler, ctx, result, delete_ctx;
        EXECUTE format('SELECT jsonb_agg(to_jsonb(r)) FROM %s r', old_rel) INTO checked_snapshot;
        IF checked_snapshot IS DISTINCT FROM old_snapshot THEN
            RAISE EXCEPTION 'OnDelete changed the old snapshot: %', handler;
        END IF;
        IF result.failed THEN
            EXECUTE format('DROP TABLE IF EXISTS %s', old_rel);
            RETURN;
        END IF;
    END LOOP;
    EXECUTE format('SELECT "version$" FROM %I.%I WHERE "ref$" = $1',
        current_schema(), object_type.type_name) INTO actual_version USING in_object_ref;
    GET DIAGNOSTICS affected = ROW_COUNT;
    IF affected <> 0 THEN RAISE EXCEPTION 'OnDelete recreated the deleted identity'; END IF;
    IF NOT in_load_mode OR object_type.typ='md_exchange_plan' THEN
        IF hierarchical THEN
            EXECUTE format(
                'SELECT EXISTS (SELECT FROM %I.%I WHERE "parent$" = $1 AND NOT ("ref$"::uuid = ANY($2)))',
                current_schema(), object_type.type_name
            ) INTO has_residual_dep USING in_object_ref, io_visited;
            IF has_residual_dep THEN
                CALL a_log_error(result.msg, result.failed, 'OnDelete created a hierarchical child dependency');
                EXECUTE format('DROP TABLE IF EXISTS %s', old_rel);
                RETURN;
            END IF;
        END IF;
        FOR sub_check IN SELECT value FROM jsonb_array_elements(sub_types) LOOP
            EXECUTE format(
                'SELECT EXISTS (SELECT FROM %I.%I WHERE "owner$" = $1::%I.%I AND NOT ("ref$"::uuid = ANY($2)))',
                current_schema(), sub_check ->> 'type_name', current_schema(), sub_check ->> 'field_type_name'
            ) INTO has_residual_dep USING in_object_ref, io_visited;
            IF has_residual_dep THEN
                CALL a_log_error(result.msg, result.failed, 'OnDelete created a subordinate object dependency');
                EXECUTE format('DROP TABLE IF EXISTS %s', old_rel);
                RETURN;
            END IF;
        END LOOP;
        FOR master_check IN SELECT value FROM jsonb_array_elements(master_regs) LOOP
            EXECUTE format('SELECT EXISTS (SELECT FROM %I.%I AS target WHERE (%s))',
                current_schema(), master_check ->> 'type_name', master_check ->> 'match_sql')
                INTO has_master_rows USING in_object_ref;
            IF has_master_rows THEN
                CALL a_log_error(result.msg, result.failed, 'OnDelete created a master register dependency');
                EXECUTE format('DROP TABLE IF EXISTS %s', old_rel);
                RETURN;
            END IF;
        END LOOP;
        FOR recorder_check IN SELECT value FROM jsonb_array_elements(recorder_regs) LOOP
            EXECUTE format('SELECT EXISTS (SELECT FROM %1$I.%2$I WHERE "recorder$" = $1::%1$I.%3$I)',
                current_schema(), recorder_check ->> 'type_name', recorder_check ->> 'field_type_name')
                INTO has_movements USING in_object_ref;
            IF has_movements THEN
                CALL a_log_error(result.msg, result.failed, 'OnDelete created register movements for a deleted recorder');
                EXECUTE format('DROP TABLE IF EXISTS %s', old_rel);
                RETURN;
            END IF;
        END LOOP;
    END IF;
    IF object_type.typ='md_exchange_plan' THEN
        -- OnDelete can add references after the marked-deletion preview.
        IF in_allowed_candidates IS NOT NULL AND EXISTS (SELECT FROM a_find_references(ARRAY[in_object_ref]) h
                WHERE h.blocks_deletion AND NOT coalesce(in_allowed_candidates ? h.source_ref::text,false))
            THEN
            CALL a_log_error(result.msg, result.failed, 'exchange_node_in_use');
            EXECUTE format('DROP TABLE IF EXISTS %s', old_rel);
            RETURN;
        END IF;
    ELSE
        CALL a_exchange_changed(object_type.id,jsonb_build_object('-1',in_object_ref),true,old_snapshot);
    END IF;
    CALL a_exchange_end_scope(object_type.id);
    io_audit := io_audit || jsonb_build_array(jsonb_build_object(
        'ref', in_object_ref,
        'type_id', object_type.id,
        'presentation', coalesce(presentation, ''),
        'version', old_snapshot -> 0 ->> 'version$',
        'is_deleted', (old_snapshot -> 0 ->> 'is_deleted$')::boolean
    ));
    EXECUTE format('DROP TABLE %s', old_rel);
    out_deleted := true;
END;
$delete_node$ LANGUAGE plpgsql;

DROP PROCEDURE IF EXISTS a_delete_obj_tracked CASCADE;
CREATE PROCEDURE a_delete_obj_tracked(
    IN ctx a_ctx, INOUT result a_result, IN in_type_id text, IN in_object_ref uuid,
    IN in_expected_version bigint, IN in_load_mode boolean,
    OUT removed boolean, OUT deleted_audit jsonb,
    IN in_allowed_candidates jsonb DEFAULT NULL,
    IN in_emit_audit boolean DEFAULT true,
    IN in_done_rel regclass DEFAULT NULL,
    IN in_done_types_rel regclass DEFAULT NULL,
    IN in_done_regs_rel regclass DEFAULT NULL
) AS $delete_tracked$
DECLARE
    visited uuid[] := '{}';
    audit jsonb := '[]'::jsonb;
    nested_audit jsonb := '[]'::jsonb;
    full_audit jsonb := '[]'::jsonb;
    audit_entry jsonb;
    deleted boolean := false;
    delete_refused boolean := false;
    audit_token text;
    audit_rel_name text;
    nested_rel_name text;
    watch_rel_name text;
    audit_seq_reg regclass;
    owns_audit_queue boolean := false;
    audit_seq_before bigint := 0;
    audit_seq_after bigint := 0;
    inserted_seq bigint;
    is_cascaded boolean;
    prev_nest_depth integer := 0;
    prev_enable_seqscan text;
    has_watched_writes boolean := false;
    watch_type_id text;
    watch_self_oid oid;
    watch_type_seen boolean;
    active_scope_token text;
    active_scope_rel regclass;
    track_counts_on boolean := false;
    before_write_stats jsonb := '{}'::jsonb;
    check_grp record;
    recreated boolean;
    has_dep boolean;
    sub_type record;
    master_reg record;
    rec_reg record;
    has_rec_rows boolean;
    q_row record;
    emit_ctx a_ctx;
BEGIN
    removed := false;
    deleted_audit := '[]'::jsonb;
    IF result.failed THEN RETURN; END IF;
    active_scope_token := nullif(current_setting('r1.delete_scope_token', true), '');
    CALL a_exchange_barrier();
    IF active_scope_token IS NOT NULL THEN
        IF active_scope_token !~ '^[0-9a-f]{32}$' THEN
            RAISE EXCEPTION 'Delete scope does not belong to the active operation';
        END IF;
        SELECT c.oid::regclass
          INTO active_scope_rel
          FROM pg_class c
         WHERE c.relnamespace = pg_my_temp_schema()
           AND c.relname = 'a_del_scope_' || active_scope_token
           AND c.relkind = 'r'
           AND pg_get_userbyid(c.relowner) = current_user
           AND obj_description(c.oid, 'pg_class') = 'typeser:delete_scope:' || active_scope_token
           AND NOT has_table_privilege('r1_runtime', c.oid, 'INSERT')
           AND NOT has_table_privilege('r1_runtime', c.oid, 'SELECT');
        IF active_scope_rel IS NULL THEN
            RAISE EXCEPTION 'Delete scope does not belong to the active operation';
        END IF;
    END IF;
    -- Nested calls (including marked deletion) join the active queue. Only a
    -- standalone root may claim the empty tables of a completed root in this transaction.
    audit_token := nullif(current_setting('r1.delete_audit_token', true), '');
    IF audit_token IS NULL AND in_emit_audit IS NOT FALSE THEN
        owns_audit_queue := true;
        audit_token := nullif(current_setting('r1.delete_idle_audit_token', true), '');
    END IF;
    IF audit_token IS NOT NULL THEN
        IF audit_token !~ '^[0-9a-f]{32}$' THEN
            RAISE EXCEPTION 'Delete audit queue does not belong to the active operation';
        END IF;
        SELECT format('%I.%I', n.nspname, c.relname)
          INTO audit_rel_name
          FROM pg_class c
          JOIN pg_namespace n ON n.oid = c.relnamespace
         WHERE c.relnamespace = pg_my_temp_schema()
           AND c.relname = 'a_del_audit_' || audit_token
           AND c.relkind = 'r'
           AND pg_get_userbyid(c.relowner) = current_user
           AND obj_description(c.oid, 'pg_class') =
               CASE WHEN owns_audit_queue THEN 'typeser:delete_idle:' ELSE 'typeser:delete_audit:' END || audit_token
           AND NOT has_table_privilege('r1_runtime', c.oid, 'INSERT')
           AND NOT has_table_privilege('r1_runtime', c.oid, 'SELECT');
        SELECT format('%I.%I', n.nspname, c.relname)
          INTO nested_rel_name
          FROM pg_class c
          JOIN pg_namespace n ON n.oid = c.relnamespace
         WHERE c.relnamespace = pg_my_temp_schema()
           AND c.relname = 'a_del_nested_' || audit_token
           AND c.relkind = 'r'
           AND pg_get_userbyid(c.relowner) = current_user
           AND obj_description(c.oid, 'pg_class') = 'typeser:delete_nested:' || audit_token
           AND NOT has_table_privilege('r1_runtime', c.oid, 'INSERT')
           AND NOT has_table_privilege('r1_runtime', c.oid, 'SELECT');
        SELECT format('%I.%I', n.nspname, c.relname)
          INTO watch_rel_name
          FROM pg_class c
          JOIN pg_namespace n ON n.oid = c.relnamespace
         WHERE c.relnamespace = pg_my_temp_schema()
           AND c.relname = 'a_del_watch_' || audit_token
           AND c.relkind = 'r'
           AND pg_get_userbyid(c.relowner) = current_user
           AND obj_description(c.oid, 'pg_class') = 'typeser:delete_watch:' || audit_token
           AND NOT has_table_privilege('r1_runtime', c.oid, 'INSERT')
           AND NOT has_table_privilege('r1_runtime', c.oid, 'SELECT');
        IF audit_rel_name IS NULL OR nested_rel_name IS NULL OR watch_rel_name IS NULL THEN
            RAISE EXCEPTION 'Delete audit queue does not belong to the active operation';
        END IF;
    ELSIF owns_audit_queue THEN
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
    END IF;
    IF owns_audit_queue THEN
        EXECUTE format('COMMENT ON TABLE %s IS %L', audit_rel_name, 'typeser:delete_audit:' || audit_token);
        PERFORM set_config('r1.delete_idle_audit_token', '', true);
        PERFORM set_config('r1.delete_audit_token', audit_token, true);
    END IF;
    IF audit_rel_name IS NOT NULL THEN
        -- Sequence increments survive savepoint rollback. Every frame starts
        -- at the actual high-water mark, even when the tables are empty.
        audit_seq_reg := pg_get_serial_sequence(audit_rel_name, 'seq')::regclass;
        EXECUTE format('SELECT CASE WHEN is_called THEN last_value ELSE 0 END FROM %s', audit_seq_reg)
            INTO audit_seq_before;
    END IF;
    prev_nest_depth := coalesce(nullif(current_setting('r1.delete_nest_depth', true), '')::integer, 0);
    IF in_load_mode IS NOT TRUE THEN
        track_counts_on := coalesce(current_setting('track_counts', true), 'off') = 'on';
    END IF;
    IF in_done_rel IS NOT NULL AND in_done_types_rel IS NOT NULL AND in_load_mode IS NOT TRUE THEN
        IF track_counts_on THEN
            IF in_done_regs_rel IS NOT NULL THEN
                EXECUTE format(
                    'WITH watched AS ( '
                    '  SELECT class_oid FROM %s '
                    '  UNION '
                    '  SELECT class_oid FROM %s '
                    ') '
                    'SELECT coalesce(jsonb_object_agg(class_oid::text, pg_stat_get_xact_tuples_inserted(class_oid) + pg_stat_get_xact_tuples_updated(class_oid)), ''{}''::jsonb) FROM watched',
                    in_done_types_rel, in_done_regs_rel
                ) INTO before_write_stats;
            ELSE
                EXECUTE format(
                    'SELECT coalesce(jsonb_object_agg(class_oid::text, pg_stat_get_xact_tuples_inserted(class_oid) + pg_stat_get_xact_tuples_updated(class_oid)), ''{}''::jsonb) FROM %s',
                    in_done_types_rel
                ) INTO before_write_stats;
            END IF;
        END IF;
    END IF;
    BEGIN
        PERFORM set_config('r1.delete_nest_depth', (prev_nest_depth + 1)::text, true);
        CALL a_delete_obj_node(ctx, result, in_type_id, in_object_ref, in_expected_version, in_load_mode IS TRUE, visited, audit, deleted, NULL, NULL, in_allowed_candidates, NULL, active_scope_rel);
        PERFORM set_config('r1.delete_nest_depth', prev_nest_depth::text, true);
        IF deleted AND result.failed IS NOT TRUE THEN
            has_watched_writes := false;
            IF audit_seq_reg IS NOT NULL AND nested_rel_name IS NOT NULL THEN
                EXECUTE format('SELECT CASE WHEN is_called THEN last_value ELSE 0 END FROM %s', audit_seq_reg)
                    INTO audit_seq_after;
                IF audit_seq_after > audit_seq_before THEN
                    IF track_counts_on AND watch_rel_name IS NOT NULL THEN
                        EXECUTE format(
                            'SELECT EXISTS (SELECT FROM %s WHERE (pg_stat_get_xact_tuples_inserted(class_oid) + pg_stat_get_xact_tuples_updated(class_oid)) > base_writes)',
                            watch_rel_name
                        ) INTO has_watched_writes;
                    ELSE
                        has_watched_writes := true;
                    END IF;
                    IF prev_nest_depth = 0 THEN
                        EXECUTE format(
                            'WITH drained AS (DELETE FROM %s WHERE seq > $1 RETURNING seq, type_id, object_ref, presentation, version, is_deleted, cascaded) '
                            'SELECT coalesce(jsonb_agg(jsonb_build_object(''ref'', object_ref, ''type_id'', type_id, ''presentation'', presentation, ''version'', version::text, ''is_deleted'', is_deleted, ''cascaded'', cascaded, ''nested'', true) ORDER BY seq), ''[]''::jsonb) '
                            'FROM drained',
                            nested_rel_name
                        ) INTO nested_audit USING audit_seq_before;
                    ELSIF in_allowed_candidates IS NOT NULL OR has_watched_writes THEN
                        prev_enable_seqscan := current_setting('enable_seqscan');
                        PERFORM set_config('enable_seqscan', 'off', true);
                        EXECUTE format(
                            'SELECT coalesce(jsonb_agg(jsonb_build_object(''ref'', object_ref, ''type_id'', type_id, ''presentation'', presentation, ''version'', version::text, ''is_deleted'', is_deleted, ''cascaded'', cascaded, ''nested'', true) ORDER BY seq), ''[]''::jsonb) '
                            'FROM %s WHERE seq > $1',
                            nested_rel_name
                        ) INTO nested_audit USING audit_seq_before;
                        PERFORM set_config('enable_seqscan', prev_enable_seqscan, true);
                    END IF;
                END IF;
            END IF;
        END IF;
        IF deleted AND result.failed IS NOT TRUE THEN
            full_audit := nested_audit || audit;
            IF in_load_mode IS NOT TRUE THEN
                -- For multi-object cascades or nested subtrees where a watched table was written
                -- after nested deletions finished (or when track_counts is off), verify all deleted
                -- identities for recreation, recorder movements, hierarchical parent$, subordinate
                -- owner$, and master$ independent registers.
                IF jsonb_array_length(audit) > 1 OR (jsonb_array_length(nested_audit) > 0 AND has_watched_writes) THEN
                    FOR check_grp IN
                        SELECT e ->> 'type_id' AS type_id, tm.type_name,
                               EXISTS (SELECT FROM a_type_field_map WHERE owner_id = tm.id AND field_id = '-6') AS is_hier,
                               array_agg(DISTINCT (e ->> 'ref')::uuid) AS refs
                        FROM jsonb_array_elements(full_audit) e
                        JOIN a_type_map tm ON tm.id = (e ->> 'type_id') AND tm.t_typ = 't'
                        GROUP BY e ->> 'type_id', tm.id, tm.type_name
                        ORDER BY e ->> 'type_id'
                    LOOP
                        EXECUTE format('SELECT EXISTS (SELECT FROM %I.%I WHERE "ref$" = ANY($1))', current_schema(), check_grp.type_name)
                            INTO recreated USING check_grp.refs;
                        IF recreated THEN
                            CALL a_log_error(result.msg, result.failed, 'A deletion handler recreated a deleted object');
                            EXIT;
                        END IF;
                        IF check_grp.is_hier THEN
                            EXECUTE format('SELECT EXISTS (SELECT FROM %I.%I WHERE "parent$" = ANY($1))',
                                current_schema(), check_grp.type_name)
                                INTO has_dep USING check_grp.refs;
                            IF has_dep THEN
                                CALL a_log_error(result.msg, result.failed, 'A deletion handler created or retained a hierarchical child dependency');
                                EXIT;
                            END IF;
                        END IF;
                        FOR sub_type IN
                            SELECT tm.type_name
                              FROM a_type_map tm
                              JOIN a_type_field_map fm ON fm.owner_id = tm.id AND fm.field_id = '-8' AND fm.field_name = 'owner$'
                              JOIN a_type_map rt ON rt.id = fm.field_type_id
                             WHERE tm.t_typ = 't' AND tm.id ~ '^1[0-9a-f]{4}$'
                               AND (rt.id = check_grp.type_id OR check_grp.type_id = ANY(rt.reference_type_ids))
                        LOOP
                            EXECUTE format('SELECT EXISTS (SELECT FROM %I.%I WHERE "owner$" = ANY($1))',
                                current_schema(), sub_type.type_name)
                                INTO has_dep USING check_grp.refs;
                            IF has_dep THEN
                                CALL a_log_error(result.msg, result.failed, 'A deletion handler created or retained a subordinate object dependency');
                                EXIT;
                            END IF;
                        END LOOP;
                        IF result.failed THEN EXIT; END IF;
                        FOR master_reg IN
                            SELECT tm.type_name,
                                   string_agg(
                                       CASE
                                           WHEN fm.field_type_t_typ IN ('f', 'u') THEN
                                               format('target.%I = ANY($1)', fm.field_name)
                                           ELSE
                                               format('((target.%I).r)::uuid = ANY($1)', fm.field_name)
                                       END,
                                       ' OR ' ORDER BY fm.attnum
                                   ) AS match_sql
                              FROM a_type_map tm
                              JOIN a_type_field_map fm ON fm.owner_id = tm.id AND fm.field_typ = 'd' AND fm.is_master
                              LEFT JOIN a_type_map rt ON fm.field_type_t_typ IN ('f', 'u') AND rt.id = fm.field_type_id
                              LEFT JOIN a_type_field_map rfm ON fm.field_type_t_typ = 'c' AND rfm.owner_id = fm.field_type_id AND rfm.field_name = 'r'
                              LEFT JOIN a_type_map rrt ON rfm.field_type_id = rrt.id
                             WHERE tm.typ = 'md_independent_info_register' AND tm.t_typ = 't' AND tm.id ~ '^1[0-9a-f]{4}$'
                               AND (
                                   (fm.field_type_t_typ IN ('f', 'u') AND (rt.id = check_grp.type_id OR check_grp.type_id = ANY(rt.reference_type_ids)))
                                   OR (fm.field_type_t_typ = 'c' AND (rrt.id = check_grp.type_id OR check_grp.type_id = ANY(rrt.reference_type_ids)))
                               )
                             GROUP BY tm.id, tm.type_name
                             ORDER BY tm.id
                        LOOP
                            EXECUTE format('SELECT EXISTS (SELECT FROM %I.%I AS target WHERE (%s))',
                                current_schema(), master_reg.type_name, master_reg.match_sql)
                                INTO has_dep USING check_grp.refs;
                            IF has_dep THEN
                                CALL a_log_error(result.msg, result.failed, 'A deletion handler created or retained a master register dependency');
                                EXIT;
                            END IF;
                        END LOOP;
                        IF result.failed THEN EXIT; END IF;
                        FOR rec_reg IN
                            SELECT tm.type_name
                              FROM a_type_map tm
                              JOIN a_type_field_map fm ON fm.owner_id = tm.id AND fm.field_name = 'recorder$'
                              JOIN a_type_map rt ON rt.id = fm.field_type_id
                             WHERE tm.typ IN ('md_info_register', 'md_accumulation_register', 'md_turnover_register', 'md_accounting_register')
                               AND tm.t_typ = 't' AND tm.id ~ '^1[0-9a-f]{4}$'
                               AND (rt.id = check_grp.type_id OR check_grp.type_id = ANY(rt.reference_type_ids))
                        LOOP
                            EXECUTE format('SELECT EXISTS (SELECT FROM %I.%I WHERE "recorder$" = ANY($1))',
                                current_schema(), rec_reg.type_name)
                                INTO has_rec_rows USING check_grp.refs;
                            IF has_rec_rows THEN
                                CALL a_log_error(result.msg, result.failed, 'A deletion handler created register movements for a deleted recorder');
                                EXIT;
                            END IF;
                        END LOOP;
                        IF result.failed THEN EXIT; END IF;
                    END LOOP;
                END IF;
                -- For batch deletions, check previously removed objects using the compact
                -- done_types/done_regs tables without rescanning done_rel unless an INSERT
                -- or UPDATE actually touched the table/register (or track_counts is off).
                IF result.failed IS NOT TRUE AND in_done_rel IS NOT NULL AND in_done_types_rel IS NOT NULL THEN
                    FOR check_grp IN EXECUTE format(
                        'SELECT type_id, type_name, class_oid FROM %s ORDER BY type_id',
                        in_done_types_rel)
                    LOOP
                        IF NOT track_counts_on
                           OR (pg_stat_get_xact_tuples_inserted(check_grp.class_oid) + pg_stat_get_xact_tuples_updated(check_grp.class_oid))
                              > coalesce((before_write_stats ->> check_grp.class_oid::text)::bigint, -1)
                        THEN
                            EXECUTE format('SELECT EXISTS (SELECT FROM %I.%I t JOIN %s d ON d.type_id = $1 AND t."ref$" = d.ref)',
                                current_schema(), check_grp.type_name, in_done_rel)
                                INTO recreated USING check_grp.type_id;
                            IF recreated THEN
                                CALL a_log_error(result.msg, result.failed, 'A deletion handler recreated a deleted object');
                                EXIT;
                            END IF;
                        END IF;
                    END LOOP;
                    IF result.failed IS NOT TRUE AND in_done_regs_rel IS NOT NULL THEN
                        FOR rec_reg IN EXECUTE format(
                            'SELECT type_id, reg_name, class_oid FROM %s ORDER BY type_id, reg_name',
                            in_done_regs_rel)
                        LOOP
                            IF NOT track_counts_on
                               OR (pg_stat_get_xact_tuples_inserted(rec_reg.class_oid) + pg_stat_get_xact_tuples_updated(rec_reg.class_oid))
                                  > coalesce((before_write_stats ->> rec_reg.class_oid::text)::bigint, -1)
                            THEN
                                EXECUTE format('SELECT EXISTS (SELECT FROM %I.%I r JOIN %s d ON d.type_id = $1 AND r."recorder$" = d.ref)',
                                    current_schema(), rec_reg.reg_name, in_done_rel)
                                    INTO has_rec_rows USING rec_reg.type_id;
                                IF has_rec_rows THEN
                                    CALL a_log_error(result.msg, result.failed, 'A deletion handler created register movements for a deleted recorder');
                                    EXIT;
                                END IF;
                            END IF;
                        END LOOP;
                    END IF;
                END IF;
            END IF;
        END IF;
        IF result.failed THEN
            delete_refused := true;
            RAISE EXCEPTION USING ERRCODE = 'R1001', MESSAGE = 'Delete refused';
        END IF;
        -- Buffer this call's own Delete audit inside the subtransaction so any rollback
        -- of this call or of an enclosing batch/cycle discards buffered entries automatically.
        -- Each nested object is written once into nested_rel_name (indexed by seq); enclosing
        -- frames inspect their subtree by seq > audit_seq_before and depth 0 drains once.
        IF deleted AND in_emit_audit IS NOT FALSE AND audit_rel_name IS NOT NULL THEN
            FOR audit_entry IN SELECT value FROM jsonb_array_elements(audit) LOOP
                is_cascaded := ((audit_entry ->> 'ref')::uuid <> in_object_ref);
                EXECUTE format(
                    'INSERT INTO %s (real_user_ref, current_user_ref, request_id, session_id, request_mode, site, proc, type_id, object_ref, presentation, version, is_deleted, cascaded) '
                    'VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13) RETURNING seq',
                    audit_rel_name)
                    INTO inserted_seq
                    USING ctx.real_user_ref, ctx.current_user_ref, ctx.request_id, ctx.session_id,
                          ctx.request_mode::text, ctx.site::uuid, ctx.proc,
                          audit_entry ->> 'type_id', (audit_entry ->> 'ref')::uuid,
                          audit_entry ->> 'presentation', (audit_entry ->> 'version')::bigint,
                          (audit_entry ->> 'is_deleted')::boolean, is_cascaded;
                IF prev_nest_depth > 0 AND nested_rel_name IS NOT NULL THEN
                    EXECUTE format(
                        'INSERT INTO %s (seq, type_id, object_ref, presentation, version, is_deleted, cascaded) '
                        'VALUES ($1, $2, $3, $4, $5, $6, $7)',
                        nested_rel_name)
                        USING inserted_seq, audit_entry ->> 'type_id', (audit_entry ->> 'ref')::uuid,
                              audit_entry ->> 'presentation', (audit_entry ->> 'version')::bigint,
                              (audit_entry ->> 'is_deleted')::boolean, is_cascaded;
                END IF;
            END LOOP;
            IF watch_rel_name IS NOT NULL THEN
                IF prev_nest_depth > 0 THEN
                    -- Register watched tables (self, subordinates, master registers, recorder registers)
                    -- once per distinct deleted type so enclosing frames only re-read nested_rel_name
                    -- when an INSERT or UPDATE actually touches a watched table.
                    FOR watch_type_id IN
                        SELECT DISTINCT e ->> 'type_id' FROM jsonb_array_elements(audit) e
                    LOOP
                        SELECT tm.class_oid INTO watch_self_oid FROM a_type_map tm WHERE tm.id = watch_type_id AND tm.t_typ = 't';
                        IF watch_self_oid IS NULL THEN CONTINUE; END IF;
                        EXECUTE format('SELECT EXISTS (SELECT FROM %s WHERE class_oid = $1 AND is_type_self)', watch_rel_name)
                            INTO watch_type_seen USING watch_self_oid;
                        IF NOT watch_type_seen THEN
                            EXECUTE format(
                                'INSERT INTO %s (class_oid, base_writes, is_type_self) '
                                'VALUES ($1, pg_stat_get_xact_tuples_inserted($1) + pg_stat_get_xact_tuples_updated($1), true) '
                                'ON CONFLICT (class_oid) DO UPDATE SET is_type_self = true',
                                watch_rel_name) USING watch_self_oid;
                            EXECUTE format(
                                'WITH dep_oids AS ( '
                                '  SELECT tm.class_oid FROM a_type_map tm '
                                '  JOIN a_type_field_map fm ON fm.owner_id = tm.id AND fm.field_id = ''-8'' AND fm.field_name = ''owner$'' '
                                '  JOIN a_type_map rt ON rt.id = fm.field_type_id '
                                '  WHERE tm.t_typ = ''t'' AND tm.id ~ ''^1[0-9a-f]{4}$'' '
                                '    AND (rt.id = $1 OR $1 = ANY(rt.reference_type_ids)) '
                                '  UNION '
                                '  SELECT tm.class_oid FROM a_type_map tm '
                                '  JOIN a_type_field_map fm ON fm.owner_id = tm.id AND fm.field_typ = ''d'' AND fm.is_master '
                                '  LEFT JOIN a_type_map rt ON fm.field_type_t_typ IN (''f'', ''u'') AND rt.id = fm.field_type_id '
                                '  LEFT JOIN a_type_field_map rfm ON fm.field_type_t_typ = ''c'' AND rfm.owner_id = fm.field_type_id AND rfm.field_name = ''r'' '
                                '  LEFT JOIN a_type_map rrt ON rfm.field_type_id = rrt.id '
                                '  WHERE tm.typ = ''md_independent_info_register'' AND tm.t_typ = ''t'' AND tm.id ~ ''^1[0-9a-f]{4}$'' '
                                '    AND ((fm.field_type_t_typ IN (''f'', ''u'') AND (rt.id = $1 OR $1 = ANY(rt.reference_type_ids))) '
                                '      OR (fm.field_type_t_typ = ''c'' AND (rrt.id = $1 OR $1 = ANY(rrt.reference_type_ids)))) '
                                '  UNION '
                                '  SELECT tm.class_oid FROM a_type_map tm '
                                '  JOIN a_type_field_map fm ON fm.owner_id = tm.id AND fm.field_name = ''recorder$'' '
                                '  JOIN a_type_map rt ON rt.id = fm.field_type_id '
                                '  WHERE tm.typ IN (''md_info_register'', ''md_accumulation_register'', ''md_turnover_register'', ''md_accounting_register'') '
                                '    AND tm.t_typ = ''t'' AND tm.id ~ ''^1[0-9a-f]{4}$'' '
                                '    AND (rt.id = $1 OR $1 = ANY(rt.reference_type_ids)) '
                                ') '
                                'INSERT INTO %s (class_oid, base_writes, is_type_self) '
                                'SELECT class_oid, pg_stat_get_xact_tuples_inserted(class_oid) + pg_stat_get_xact_tuples_updated(class_oid), false '
                                'FROM dep_oids WHERE class_oid IS NOT NULL '
                                'ON CONFLICT (class_oid) DO NOTHING',
                                watch_rel_name) USING watch_type_id;
                        END IF;
                    END LOOP;
                ELSIF audit_seq_after > audit_seq_before THEN
                    EXECUTE format('DELETE FROM %s', watch_rel_name);
                END IF;
            END IF;
        END IF;
    EXCEPTION
        WHEN SQLSTATE 'R1001' THEN
            PERFORM set_config('r1.delete_nest_depth', prev_nest_depth::text, true);
            IF NOT delete_refused THEN RAISE; END IF;
            deleted := false; -- Rolls back the root object, cascaded/nested deletions, and buffered audit entries while keeping result.failed and result.msg.
    END;
    IF deleted AND result.failed IS NOT TRUE THEN
        removed := true;
        deleted_audit := full_audit;
    END IF;
    IF owns_audit_queue THEN
        IF removed THEN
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
        END IF;
        -- Keep the physical tables until ON COMMIT DROP. Rows, ownership
        -- markers and SET LOCAL changes roll back together on any exception.
        EXECUTE format('DELETE FROM %s', watch_rel_name);
        EXECUTE format('DELETE FROM %s', nested_rel_name);
        EXECUTE format('DELETE FROM %s', audit_rel_name);
        EXECUTE format('COMMENT ON TABLE %s IS %L', audit_rel_name, 'typeser:delete_idle:' || audit_token);
        PERFORM set_config('r1.delete_audit_token', '', true);
        PERFORM set_config('r1.delete_idle_audit_token', audit_token, true);
    END IF;
END;
$delete_tracked$ LANGUAGE plpgsql;
REVOKE ALL ON PROCEDURE a_delete_obj_tracked(a_ctx,a_result,text,uuid,bigint,boolean,jsonb,boolean,regclass,regclass,regclass) FROM PUBLIC, r1_runtime;

DROP PROCEDURE IF EXISTS a_call_delete_obj CASCADE;
CREATE PROCEDURE a_call_delete_obj(
    IN ctx a_ctx, INOUT result a_result, IN data anyelement, OUT removed boolean,
    IN in_load_mode boolean DEFAULT false
) AS $delete$
DECLARE
    object_type record;
    object_ref uuid;
    expected_version bigint;
    deleted_audit jsonb;
BEGIN
    removed := false;
    IF result.failed THEN RETURN; END IF;
    CALL a_exchange_barrier();
    SELECT tm.* INTO object_type FROM pg_type pt JOIN a_type_map tm ON tm.class_oid = pt.typrelid
    WHERE pt.oid = pg_typeof(data)::oid AND tm.t_typ = 't'
      AND tm.typ IN ('md_catalog', 'md_document', 'md_characteristic_type_plan', 'md_chart_of_accounts', 'md_settings', 'md_exchange_plan')
      AND tm.id <> '1f830';
    IF NOT FOUND THEN RAISE EXCEPTION 'Deletion requires a published persistent object composite'; END IF;
    IF object_type.typ = 'md_settings' THEN
        CALL a_log_error(result.msg, result.failed, 'The single Settings record cannot be deleted');
        RETURN;
    END IF;
    EXECUTE 'SELECT ($1)."ref$"::uuid, ($1)."version$"::bigint'
        INTO object_ref, expected_version USING data;
    IF object_ref IS NULL OR right(object_ref::text, 4) <> right(object_type.id, 4)
       OR expected_version IS NULL OR expected_version < 0 THEN
        RAISE EXCEPTION 'Deletion requires an existing typed reference and a non-negative expected version';
    END IF;
    IF cardinality(object_type.before_delete) = 0 THEN
        CALL a_log_error(result.msg, result.failed, 'Deletion requires a BeforeDelete authorization handler');
        RETURN;
    END IF;
    CALL a_delete_obj_tracked(ctx, result, object_type.id, object_ref, expected_version, in_load_mode IS TRUE, removed, deleted_audit);
END;
$delete$ LANGUAGE plpgsql;

-- Increment the last Unicode scalar with a successor; the maximal scalar carries to its left.
CREATE OR REPLACE FUNCTION a_prefix_upper_bound(in_prefix text) RETURNS text
LANGUAGE plpgsql IMMUTABLE STRICT AS $$
DECLARE i integer; cp integer;
BEGIN
    FOR i IN REVERSE char_length(in_prefix)..1 LOOP
        cp := ascii(substr(in_prefix,i,1));
        IF cp < 1114111 THEN RETURN left(in_prefix,i-1) || chr(CASE WHEN cp=55295 THEN 57344 ELSE cp+1 END); END IF;
    END LOOP;
    RETURN NULL;
END $$;

CREATE OR REPLACE FUNCTION a_next_object_code(in_type_id text, in_row jsonb,
    in_prefix text DEFAULT '', in_suffix_width integer DEFAULT NULL) RETURNS text
LANGUAGE plpgsql AS $$
DECLARE t record; scope text; p text := btrim(in_prefix); upper_p text; last_code text; digits text;
    effective text; width integer; next_digits text; query text; raw_prefix text;
    field record; default_ref jsonb;
BEGIN
    CALL a_exchange_barrier();
    SELECT tm.numbering_scope,tm.numbering_series_id,d.typbasetype IN ('text'::regtype,'varchar'::regtype) AS is_text,
        CASE WHEN d.typtypmod>4 THEN d.typtypmod-4 END AS max_length
        INTO STRICT t FROM a_type_map tm JOIN pg_attribute a ON a.attrelid=tm.class_oid AND a.attname='code$' AND NOT a.attisdropped
        JOIN pg_type d ON d.oid=a.atttypid
        WHERE tm.id=in_type_id AND tm.numbering_scope IS NOT NULL;
    -- Partial JSON candidates use the same typed empty references as object save.
    IF t.numbering_scope='within_owner' AND NOT (in_row ? 'owner$') OR
       t.numbering_scope='within_parent' AND NOT (in_row ?& ARRAY['owner$','parent$']) THEN
        FOR field IN SELECT f.field_name,f.field_type_id,f.field_typ FROM a_type_field_map f
            WHERE f.owner_id=in_type_id AND (f.field_name='owner$' OR t.numbering_scope='within_parent' AND f.field_name='parent$')
              AND NOT (in_row ? f.field_name) LOOP
            EXECUTE 'SELECT to_jsonb(' || a_conf_json_value_sql('field',field.field_type_id,field.field_typ,'null'::jsonb) || ')'
                INTO default_ref;
            in_row := in_row || jsonb_build_object(field.field_name,default_ref);
        END LOOP;
    END IF;
    scope := a_number_scope(t.numbering_scope,in_row);
    PERFORM a_tx_lock(a_number_area(t.numbering_series_id,scope));
    PERFORM a_tx_check(ARRAY[a_number_area(t.numbering_series_id,scope)],true);
    IF NOT t.is_text THEN
        IF p IS DISTINCT FROM '' OR in_suffix_width IS NOT NULL THEN
            PERFORM a_raise_error('A prefix or suffix width requires a string object code');
        END IF;
        RETURN (SELECT (coalesce(max(n.code_num),0)+1)::text FROM a_object_number n
            WHERE n.series_id=t.numbering_series_id AND n.scope_key=scope AND n.code_num>0);
    END IF;
    IF p IS NULL OR in_suffix_width < 1 OR
        coalesce(in_suffix_width,0) > t.max_length-char_length(p) OR
        in_suffix_width IS NULL AND char_length(p)>coalesce(t.max_length,11)
    THEN PERFORM a_raise_error('The prefix and number must fit the object code field'); END IF;
    upper_p := a_prefix_upper_bound(p);
    query := 'SELECT code_text FROM a_object_number WHERE series_id=$1 AND scope_key=$2 AND code_text IS NOT NULL';
    IF p <> '' THEN
        query := query || ' AND code_text >= $3 COLLATE "C"';
        IF upper_p IS NOT NULL THEN query := query || ' AND code_text < $4 COLLATE "C"'; END IF;
    END IF;
    IF in_suffix_width IS NOT NULL THEN
        query := query || $filter$ AND code_text >= ($3 || repeat('0',$5)) COLLATE "C" AND code_text <= ($3 || repeat('9',$5)) COLLATE "C"
            AND char_length(code_text)=char_length($3)+$5 AND right(code_text,$5) ~ '^[0-9]+$'$filter$;
    END IF;
    EXECUTE query || ' ORDER BY code_text COLLATE "C" DESC LIMIT 1' INTO last_code USING t.numbering_series_id,scope,p,upper_p,in_suffix_width;
    effective := p;
    IF last_code IS NOT NULL THEN
        digits := substring(substr(last_code,char_length(p)+1) from '[0-9]+$');
        raw_prefix := left(last_code,char_length(last_code)-coalesce(char_length(digits),0));
        effective := rtrim(raw_prefix);
    END IF;
    width := coalesce(in_suffix_width,char_length(digits),coalesce(t.max_length,11)-char_length(effective));
    next_digits := (coalesce(digits::numeric,0)+1)::text;
    IF last_code IS NULL AND width=0 THEN RETURN p; END IF;
    IF char_length(next_digits)>width THEN PERFORM a_raise_error('The object code series is full'); END IF;
    IF digits IS NOT NULL AND in_suffix_width IS NULL THEN width := width+char_length(raw_prefix)-char_length(effective); END IF;
    RETURN effective || lpad(next_digits,width,'0');
END $$;

CREATE OR REPLACE FUNCTION a_next_object_code(in_type_id text, in_candidate regclass,
    in_prefix text DEFAULT '', in_suffix_width integer DEFAULT NULL) RETURNS text
LANGUAGE plpgsql AS $$
DECLARE candidate jsonb;
BEGIN
    EXECUTE format('SELECT to_jsonb(r) FROM %s r',in_candidate) INTO STRICT candidate;
    RETURN a_next_object_code(in_type_id,candidate,in_prefix,in_suffix_width);
END $$;

CREATE OR REPLACE FUNCTION a_next_document_number(in_type_id text, in_date timestamp,
    in_prefix text DEFAULT '', in_suffix_width integer DEFAULT NULL) RETURNS text
LANGUAGE sql VOLATILE AS $$
    SELECT a_next_object_code(in_type_id,jsonb_build_object('date$',in_date),in_prefix,in_suffix_width)
$$;

CREATE OR REPLACE PROCEDURE a_number_candidate(IN in_type_id text, IN in_ref uuid,
    IN in_candidate regclass, INOUT in_row jsonb)
LANGUAGE plpgsql AS $$
DECLARE t record; candidate jsonb; scope text; code numeric; code_str text; duplicate boolean;
BEGIN
    SELECT tm.*, d.typbasetype IN ('text'::regtype,'varchar'::regtype) AS is_text INTO t
        FROM a_type_map tm JOIN pg_attribute f ON f.attrelid=tm.class_oid AND f.attname='code$' AND NOT f.attisdropped
        JOIN pg_type d ON d.oid=f.atttypid WHERE tm.id=in_type_id AND tm.numbering_scope IS NOT NULL
        AND (tm.auto_numbering OR tm.check_unique);
    IF NOT FOUND THEN RETURN; END IF;
    IF in_candidate IS NULL THEN
        candidate := in_row;
    ELSE
        EXECUTE format('SELECT to_jsonb(r) FROM %s r',in_candidate) INTO STRICT candidate;
    END IF;
    scope := a_number_scope(t.numbering_scope,candidate);
    IF t.auto_numbering AND (CASE WHEN t.is_text THEN nullif(rtrim(candidate->>'code$'),'') IS NULL
        ELSE nullif((candidate->>'code$')::numeric,0) IS NULL END) THEN
        PERFORM a_tx_locks(ARRAY[a_number_area(t.numbering_series_id,scope)],
            ARRAY(SELECT a_number_area(series_id,scope_key) FROM a_object_number WHERE object_ref=in_ref));
    END IF;
    IF t.is_text THEN
        code_str := nullif(rtrim(candidate->>'code$'),'');
        IF code_str IS NULL AND t.auto_numbering THEN
            code_str := a_next_object_code(in_type_id,candidate);
            IF in_candidate IS NULL THEN
                in_row := jsonb_set(candidate,'{code$}',to_jsonb(code_str));
            ELSE
                EXECUTE format('UPDATE %s SET "code$"=$1',in_candidate) USING code_str;
            END IF;
        END IF;
    ELSE
        code := nullif((candidate->>'code$')::numeric,0);
        IF code < 0 OR code <> trunc(code) THEN PERFORM a_raise_error('Object code must be a non-negative integer'); END IF;
        IF code IS NULL AND t.auto_numbering THEN
            code := a_next_object_code(in_type_id,candidate)::numeric;
            IF in_candidate IS NULL THEN
                in_row := jsonb_set(candidate,'{code$}',to_jsonb(code));
            ELSE
                EXECUTE format('UPDATE %s SET "code$"=$1',in_candidate) USING code;
            END IF;
        END IF;
    END IF;
    IF NOT a_lock_number_change(in_ref,CASE WHEN code IS NOT NULL OR code_str IS NOT NULL THEN
        ROW(in_ref,in_type_id,t.numbering_series_id,scope,code,code_str)::a_object_number END,false) THEN RETURN; END IF;
    IF NOT t.check_unique OR (code IS NULL AND code_str IS NULL) THEN RETURN; END IF;
    IF t.is_text THEN
        SELECT EXISTS(SELECT FROM a_object_number n WHERE n.series_id=t.numbering_series_id AND n.scope_key=scope
            AND n.code_text=code_str AND n.object_ref<>in_ref) INTO duplicate;
    ELSE
        SELECT EXISTS(SELECT FROM a_object_number n WHERE n.series_id=t.numbering_series_id AND n.scope_key=scope
            AND n.code_num=code AND n.object_ref<>in_ref) INTO duplicate;
    END IF;
    IF duplicate THEN PERFORM a_raise_error('Object code is already in use within its numbering series'); END IF;
END $$;
REVOKE ALL ON PROCEDURE a_number_candidate(text,uuid,regclass,jsonb) FROM PUBLIC,r1_runtime;

CREATE OR REPLACE PROCEDURE a_number_candidate(IN in_type_id text, IN in_ref uuid, IN in_candidate regclass)
LANGUAGE plpgsql AS $$
DECLARE scratch jsonb;
BEGIN
    CALL a_number_candidate(in_type_id,in_ref,in_candidate,scratch);
END $$;

CREATE OR REPLACE FUNCTION a_conf_scalar_json_expr(in_type_id text, in_expr text, in_array boolean DEFAULT false)
RETURNS text AS $$
BEGIN
    IF EXISTS (SELECT FROM a_type_map WHERE id = in_type_id AND typ::text = 'md_shared_scalar') THEN
        RETURN format('to_jsonb((%s)::%s)', in_expr, CASE WHEN in_array THEN 'text[]' ELSE 'text' END);
    END IF;
    IF EXISTS (SELECT 1 FROM a_type_map WHERE id = in_type_id AND typ::text = 'md_temporal') THEN
        IF in_array THEN
            RETURN format(
                'CASE WHEN %1$s IS NULL THEN NULL::jsonb ELSE coalesce((SELECT jsonb_agg(to_jsonb(to_char(v::timestamp, ''YYYY-MM-DD"T"HH24:MI:SS.MS'') || ''Z'') ORDER BY n) FROM unnest(%1$s) WITH ORDINALITY AS t(v, n)), ''[]''::jsonb) END',
                in_expr
            );
        END IF;
        RETURN format(
            'CASE WHEN %1$s IS NULL THEN NULL::jsonb ELSE to_jsonb(to_char((%1$s)::timestamp, ''YYYY-MM-DD"T"HH24:MI:SS.MS'') || ''Z'') END',
            in_expr
        );
    END IF;
    RETURN format('to_jsonb(%s)', in_expr);
END;
$$ LANGUAGE plpgsql STABLE;

DROP FUNCTION IF EXISTS a_conf_json_value_sql(text, text, a_attr_typ, jsonb) CASCADE;

CREATE FUNCTION a_conf_json_value_sql(
    in_mode text, -- 'field' | 'record'
    in_type_id text,
    in_field_typ a_attr_typ,
    in_value jsonb
)
    RETURNS text
AS
$$
DECLARE
    r_type         record;
    r_raw_type     record;
    r_field        record;
    type_sql       text;
    array_type_sql text;
    v_exprs        text[]  := '{}';
    v_item         jsonb;
    v_item_expr    text;
    v_union_marker text;
    v_union_value  jsonb;
    v_public_type_id text;
    v_type_suffix text;
    v_type_code integer;
    v_type_count integer;
    v_is_single_field_raw boolean := false;
BEGIN
    /*
         ============================================================
         RECORD MODE
         Input JSON identity:
             recursive field-ID object

         PostgreSQL ROW(...)::composite order:
             physical attribute order / attnum ASC
         ============================================================
      */
    IF in_mode = 'record' THEN

        SELECT tm.id,
               tm.t_typ,
               tm.typ,
               tm.type_name
        INTO r_type
        FROM a_type_map tm
        WHERE tm.id = in_type_id;

        IF NOT FOUND THEN
            RAISE EXCEPTION 'Type id not found: %', in_type_id;
        END IF;

        IF r_type.t_typ NOT IN ('c', 'r') AND NOT (
            r_type.t_typ = 't' AND r_type.typ = 'md_independent_info_register'
        ) THEN
            RAISE EXCEPTION
                'Record mode expects composite type. type_id=%, t_typ=%',
                in_type_id,
                r_type.t_typ;
        END IF;

        IF r_type.typ = 'md_scalar_ref_union' THEN
            v_union_marker := NULL;
            v_union_value := NULL;

            IF in_value IS NOT NULL AND jsonb_typeof(in_value) <> 'null' THEN
                IF jsonb_typeof(in_value) <> 'array' OR jsonb_array_length(in_value) <> 2 THEN
                    RAISE EXCEPTION
                        'Union value must be [marker, value]. type_id=%, value=%',
                        in_type_id,
                        in_value;
                END IF;
                IF jsonb_typeof(in_value -> 0) <> 'number' THEN
                    RAISE EXCEPTION
                        'Union marker must be a JSON integer tag. type_id=%, marker=%, value=%',
                        in_type_id,
                        in_value -> 0,
                        in_value;
                END IF;

                v_union_marker := a_jsonb_scalar_to_text(in_value -> 0);
                v_union_marker := CASE v_union_marker
                    WHEN '0' THEN 'r'
                    WHEN '1' THEN 'b'
                    WHEN '2' THEN 'n'
                    WHEN '3' THEN 's'
                    WHEN '4' THEN 't'
                    ELSE NULL
                END;
                IF v_union_marker IS NULL THEN
                    RAISE EXCEPTION
                        'Unknown union marker. type_id=%, marker=%, value=%',
                        in_type_id,
                        in_value -> 0,
                        in_value;
                END IF;
                IF NOT EXISTS (
                    SELECT 1
                    FROM a_type_field_map f
                    WHERE f.owner_id = in_type_id
                      AND f.field_id = v_union_marker
                ) THEN
                    RAISE EXCEPTION
                        'Union marker is not configured for type. type_id=%, marker=%',
                        in_type_id,
                        v_union_marker;
                END IF;
                v_union_value := in_value -> 1;
            END IF;

            FOR r_field IN
                SELECT f.field_typ,
                       f.field_id,
                       f.field_type_id,
                       f.attnum
                FROM a_type_field_map f
                WHERE f.owner_id = in_type_id
                ORDER BY f.attnum
            LOOP
                v_item := CASE
                    WHEN r_field.field_id = v_union_marker THEN v_union_value
                    ELSE 'null'::jsonb
                END;
                IF r_field.field_id IS DISTINCT FROM v_union_marker THEN
                    SELECT format('%I', tm.type_name)
                    INTO type_sql
                    FROM a_type_map tm
                    WHERE tm.id = r_field.field_type_id;
                    v_item_expr := format('NULL::%s', type_sql);
                ELSE
                    v_item_expr := a_conf_json_value_sql(
                        'field',
                        r_field.field_type_id,
                        r_field.field_typ,
                        v_item
                    );
                END IF;
                v_exprs := v_exprs || v_item_expr;
            END LOOP;

            RETURN format(
                'ROW(%s)::%I',
                array_to_string(v_exprs, ', '),
                r_type.type_name
            );
        END IF;

        IF in_value IS NULL OR jsonb_typeof(in_value) <> 'object' THEN
            RAISE EXCEPTION
                'Composite value must be a field-ID jsonb object. type_id=%, value=%',
                in_type_id,
                in_value;
        END IF;

        /*
           Object identity is driven by the published field map, never by the
           supplied JSON keys. Unknown/malformed keys are deliberately ignored;
           the operation adapter may report their count in development mode.
        */
        IF r_type.t_typ = 'r' THEN
            SELECT EXISTS (
                SELECT 1
                FROM a_type_map public_type
                WHERE public_type.id = '1' || right(in_type_id, 4)
                  AND public_type.t_typ = 's'
            )
            INTO v_is_single_field_raw;
        END IF;

        FOR r_field IN
            SELECT f.field_typ,
                   f.field_id,
                   f.field_name,
                   f.field_type_id,
                   ft.type_name AS field_type_name,
                   ft.typ::text = 'md_shared_scalar' AS shared_scalar,
                   f.attnum
            FROM a_type_field_map f
            JOIN a_type_map ft ON ft.id = f.field_type_id
            WHERE f.owner_id = in_type_id
            ORDER BY attnum
            LOOP
                v_item := COALESCE(in_value -> r_field.field_id, 'null'::jsonb);

                IF jsonb_typeof(v_item) = 'null' AND (
                    r_field.field_id = '-17' OR v_is_single_field_raw
                ) THEN
                    v_item_expr := format('NULL::%s%I%s', CASE WHEN r_field.shared_scalar THEN 'app.' ELSE '' END,
                        r_field.field_type_name, CASE WHEN r_field.field_typ = 't' THEN '[]' ELSE '' END);
                ELSE
                    v_item_expr := a_conf_json_value_sql(
                            'field',
                            r_field.field_type_id,
                            r_field.field_typ,
                            v_item
                                   );
                END IF;

                v_exprs := v_exprs || v_item_expr;
            END LOOP;

        RETURN format(
                'ROW(%s)::%I',
                array_to_string(v_exprs, ', '),
                r_type.type_name
               );
    END IF;

    /*
       ============================================================
       FIELD MODE
       Build scalar/composite/array expression
       ============================================================
    */
    IF in_mode <> 'field' THEN
        RAISE EXCEPTION 'Unknown mode: %', in_mode;
    END IF;

    IF in_field_typ = 'q' THEN
        SELECT format('%I', tm.type_name)
        INTO type_sql
        FROM a_type_map tm
        WHERE tm.id = in_type_id
          AND tm.t_typ = 'd'
          AND tm.typ = 'md_string';
        IF NOT FOUND THEN
            RAISE EXCEPTION 'Type-token carrier domain is absent: %', in_type_id;
        END IF;

        IF in_value IS NULL OR jsonb_typeof(in_value) = 'null' THEN
            RETURN format('%L::%s', '', type_sql);
        END IF;

        IF jsonb_typeof(in_value) = 'string' THEN
            v_public_type_id := a_jsonb_scalar_to_text(in_value);
            IF v_public_type_id = '' THEN
                RETURN format('%L::%s', '', type_sql);
            END IF;
            IF v_public_type_id !~ '^([0-9a-f]{4}|1[0-9a-f]{4})$' OR NOT EXISTS (
                SELECT 1
                FROM a_type_map tm
                WHERE tm.id = v_public_type_id
                  AND tm.t_typ IN ('d', 'f', 'u', 's', 'c', 't')
                  AND (tm.t_typ <> 't' OR tm.id = '1' || right(tm.id, 4)
                       AND tm.pg_object_kind = 'table')
            ) THEN
                RAISE EXCEPTION 'Unknown public PostgreSQL value type id: %', v_public_type_id;
            END IF;
            RETURN format('%L::%s', v_public_type_id, type_sql);
        END IF;

        IF jsonb_typeof(in_value) <> 'number' THEN
            RAISE EXCEPTION 'Type-token value must be a metadata code, public type id, or null. value=%', in_value;
        END IF;
        BEGIN
            v_type_code := a_jsonb_scalar_to_text(in_value)::integer;
        EXCEPTION
            WHEN others THEN
                RAISE EXCEPTION 'Type-token metadata code must be an integer. value=%', in_value;
        END;
        IF v_type_code < -32768 OR v_type_code > 32767 THEN
            RAISE EXCEPTION 'Type-token metadata code is outside signed 16-bit range: %', v_type_code;
        END IF;
        v_type_suffix := lpad(to_hex(v_type_code & 65535), 4, '0');

        SELECT min(tm.id), count(*)
        INTO v_public_type_id, v_type_count
        FROM a_type_map tm
        WHERE right(tm.id, 4) = v_type_suffix
          AND tm.t_typ IN ('d', 'f', 'u', 's', 'c', 't')
          AND (tm.t_typ <> 't' OR
               tm.id = '1' || v_type_suffix AND tm.pg_object_kind = 'table' AND NOT EXISTS (
                   SELECT 1 FROM a_type_map ref_domain
                   WHERE ref_domain.id = v_type_suffix AND ref_domain.t_typ = 'f'
               ));

        IF v_type_count <> 1 THEN
            RAISE EXCEPTION 'Metadata type code % resolves to % public PostgreSQL value types', v_type_code, v_type_count;
        END IF;
        RETURN format('%L::%s', v_public_type_id, type_sql);
    END IF;

    SELECT tm.id,
           tm.t_typ,
           tm.typ,
           tm.type_name
    INTO r_type
    FROM a_type_map tm
    WHERE tm.id = in_type_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Field type id not found: %', in_type_id;
    END IF;

    type_sql := CASE WHEN r_type.typ::text = 'md_shared_scalar' THEN 'app.' ELSE '' END || format('%I', r_type.type_name);
    array_type_sql := type_sql || '[]';

    /*
       Missing object fields and explicit JSON null materialize the published
       descriptor default before the value enters the write pipeline.
    */
    IF in_value IS NULL OR jsonb_typeof(in_value) = 'null' THEN
        IF in_field_typ = 't' THEN
            RETURN format('ARRAY[]::%s', array_type_sql);
        ELSIF r_type.t_typ = 'c' AND r_type.typ = 'md_scalar_ref_union' THEN
            RETURN a_conf_json_value_sql('record', in_type_id, NULL, in_value);
        ELSIF r_type.t_typ IN ('c', 'r') THEN
            RETURN a_conf_json_value_sql('record', in_type_id, NULL, '{}'::jsonb);
        ELSIF r_type.t_typ = 's' OR r_type.t_typ = 'u' THEN
            /* Empty single-field and reference-only unions have no selected branch. */
            RETURN format('NULL::%s', type_sql);
        ELSIF r_type.t_typ = 'f' THEN
            RETURN format(
                '%L::%s',
                '00000000-0000-0000-0000-00000000' || right(in_type_id, 4),
                type_sql
            );
        ELSIF r_type.t_typ = 'd' AND r_type.typ = 'md_boolean' THEN
            RETURN format('false::%s', type_sql);
        ELSIF r_type.t_typ = 'd' AND r_type.typ IN ('md_number', 'md_blob') THEN
            RETURN format('0::%s', type_sql);
        ELSIF r_type.t_typ = 'd' AND r_type.typ = 'md_string' THEN
            RETURN format('%L::%s', CASE WHEN r_type.type_name = 'sys_uuid' THEN '00000000-0000-0000-0000-000000000000' ELSE '' END, type_sql);
        ELSIF r_type.t_typ = 'd' AND r_type.typ = 'md_temporal' THEN
            RETURN format('%L::%s', '0001-01-01 00:00:00', type_sql);
        END IF;
        IF r_type.typ::text = 'md_shared_scalar' THEN
            RETURN (SELECT format('%L::%s', empty_value, type_sql) FROM a_solution_scalar WHERE type_id = in_type_id);
        END IF;
        RAISE EXCEPTION 'Descriptor default is not defined for PostgreSQL type. type_id=%, t_typ=%, typ=%',
            in_type_id, r_type.t_typ, r_type.typ;
    END IF;

    /*
       Array field.

       field_typ = 't' means array/table-like field.

       If element type is composite:
           field_type_t_typ = c
           r_type.t_typ = c
           => ValueTable

       If element type is domain/scalar:
           field_type_t_typ = d
           r_type.t_typ = d
           => ValueList
    */
    IF in_field_typ = 't' THEN

        IF jsonb_typeof(in_value) <> 'array' THEN
            RAISE EXCEPTION
                'Array value must be jsonb array. type_id=%, t_typ=%, value=%',
                in_type_id,
                r_type.t_typ,
                in_value;
        END IF;

        v_exprs := '{}';

        /*
           ValueTable:
           array of composite records.
        */
        IF r_type.t_typ = 'c' OR (
            r_type.t_typ = 't' AND r_type.typ = 'md_independent_info_register'
        ) THEN

            FOR v_item IN
                SELECT value
                FROM jsonb_array_elements(in_value) AS j(value)
            LOOP
                v_item_expr := a_conf_json_value_sql(
                    'record',
                    in_type_id,
                    NULL,
                    v_item
                );

                v_exprs := v_exprs || v_item_expr;
            END LOOP;

            IF array_length(v_exprs, 1) IS NULL THEN
                RETURN format('ARRAY[]::%s', array_type_sql);
            END IF;

            RETURN format(
                'ARRAY[%s]::%s',
                array_to_string(v_exprs, ', '),
                array_type_sql
            );
        END IF;

        /*
           ValueList:
           array of domain/scalar values.
        */
        IF r_type.t_typ IN ('d', 'f', 'u') THEN

            FOR v_item IN
                SELECT value
                FROM jsonb_array_elements(in_value) AS j(value)
            LOOP
                IF r_type.t_typ = 'd' AND r_type.type_name = 'sys_any_type_id' THEN
                    v_item_expr := a_conf_json_value_sql(
                        'field',
                        in_type_id,
                        'q',
                        v_item
                    );
                ELSE
                    v_item_expr := a_conf_json_value_sql(
                        'field',
                        in_type_id,
                        NULL,
                        v_item
                    );
                END IF;

                v_exprs := v_exprs || v_item_expr;
            END LOOP;

            IF array_length(v_exprs, 1) IS NULL THEN
                RETURN format('ARRAY[]::%s', array_type_sql);
            END IF;

            RETURN format(
                'ARRAY[%s]::%s',
                array_to_string(v_exprs, ', '),
                array_type_sql
            );
        END IF;

        IF r_type.t_typ = 's' THEN
            FOR v_item IN
                SELECT value
                FROM jsonb_array_elements(in_value) AS j(value)
            LOOP
                v_exprs := v_exprs || a_conf_json_value_sql(
                    'field',
                    in_type_id,
                    NULL,
                    v_item
                );
            END LOOP;

            IF array_length(v_exprs, 1) IS NULL THEN
                RETURN format('ARRAY[]::%s', array_type_sql);
            END IF;

            RETURN format(
                'ARRAY[%s]::%s',
                array_to_string(v_exprs, ', '),
                array_type_sql
            );
        END IF;

        RAISE EXCEPTION
            'Array field supports only composite or domain element type. type_id=%, t_typ=%, typ=%',
            in_type_id,
            r_type.t_typ,
            r_type.typ;
    END IF;

    /*
       Composite scalar field.
    */
    IF r_type.t_typ = 'c' THEN
        RETURN a_conf_json_value_sql(
                'record',
                in_type_id,
                NULL,
                in_value
               );
    END IF;

    IF r_type.t_typ = 's' THEN
        SELECT tm.id,tm.type_name
        INTO r_raw_type
        FROM a_type_map tm
        WHERE tm.id = '2' || right(in_type_id, 4)
          AND tm.t_typ = 'r';

        IF NOT FOUND THEN
            RAISE EXCEPTION 'Raw composite is absent for single-field domain. type_id=%', in_type_id;
        END IF;

        RETURN format(
            '(%s)::%I',
            a_conf_json_value_sql('record', r_raw_type.id, NULL, in_value),
            r_type.type_name
        );
    END IF;

    /*
       Domain/simple scalar field.
       Values are accepted as jsonb string, number, or boolean through a_jsonb_scalar_to_text.
    */
    IF r_type.type_name = 'sys_uuid' THEN
        IF jsonb_typeof(in_value) <> 'string' THEN RAISE EXCEPTION 'Expected a UUID string' USING ERRCODE = '22P02'; END IF;
        RETURN format('%L::%s', a_scalar_uuid(in_value #>> '{}'), type_sql);
    END IF;
    IF r_type.typ::text = 'md_shared_scalar' AND (jsonb_typeof(in_value) <> 'string' OR
        NOT EXISTS (SELECT FROM a_solution_scalar WHERE type_id = in_type_id AND (in_value #>> '{}') ~ wire_pattern)) THEN
        RAISE EXCEPTION 'Invalid wire value for shared scalar %', r_type.type_name;
    END IF;
    RETURN format('%L::%s', a_jsonb_scalar_to_text(in_value), type_sql);
END;
$$ LANGUAGE plpgsql;


DROP FUNCTION IF EXISTS a_conf_ignored_json_field_count(text, a_attr_typ, jsonb) CASCADE;

CREATE FUNCTION a_conf_ignored_json_field_count(
    in_type_id text,
    in_field_typ a_attr_typ,
    in_value jsonb
) RETURNS integer
AS
$$
DECLARE
    r_type record;
    r_raw_type record;
    r_field record;
    v_item jsonb;
    v_key text;
    v_count integer := 0;
BEGIN
    IF in_value IS NULL OR jsonb_typeof(in_value) = 'null' THEN RETURN 0; END IF;

    SELECT tm.t_typ, tm.typ
    INTO r_type
    FROM a_type_map tm
    WHERE tm.id = in_type_id;
    IF NOT FOUND THEN RETURN 0; END IF;

    IF in_field_typ = 't' THEN
        IF jsonb_typeof(in_value) <> 'array' THEN RETURN 0; END IF;
        FOR v_item IN SELECT value FROM jsonb_array_elements(in_value) AS items(value)
        LOOP
            v_count := v_count + a_conf_ignored_json_field_count(in_type_id, NULL, v_item);
        END LOOP;
        RETURN v_count;
    END IF;

    IF r_type.t_typ = 's' THEN
        SELECT tm.id
        INTO r_raw_type
        FROM a_type_map tm
        WHERE tm.id = '2' || right(in_type_id, 4)
          AND tm.t_typ = 'r';
        IF NOT FOUND THEN RETURN 0; END IF;
        RETURN a_conf_ignored_json_field_count(r_raw_type.id, NULL, in_value);
    END IF;

    IF r_type.t_typ NOT IN ('c', 'r', 't') OR r_type.typ = 'md_scalar_ref_union' THEN
        RETURN 0;
    END IF;
    IF jsonb_typeof(in_value) <> 'object' THEN RETURN 0; END IF;

    FOR v_key, v_item IN SELECT key, value FROM jsonb_each(in_value)
    LOOP
        SELECT f.field_typ, f.field_type_id
        INTO r_field
        FROM a_type_field_map f
        WHERE f.owner_id = in_type_id
          AND f.field_id = v_key;
        IF NOT FOUND OR v_key !~ '^-?[1-9][0-9]*$' THEN
            v_count := v_count + 1;
        ELSE
            v_count := v_count + a_conf_ignored_json_field_count(
                r_field.field_type_id,
                r_field.field_typ,
                v_item
            );
        END IF;
    END LOOP;
    RETURN v_count;
END;
$$ LANGUAGE plpgsql STABLE;


DROP FUNCTION IF EXISTS a_write_temp_row(regclass, anyelement) CASCADE;

CREATE FUNCTION a_write_temp_row(
    in_relation regclass,
    in_row anyelement
) RETURNS anyelement
AS
$$
DECLARE
    row_count bigint;
BEGIN
    IF in_relation IS NULL THEN
        RAISE EXCEPTION 'Write temporary relation is not initialized';
    END IF;
    EXECUTE format('SELECT count(*) FROM %s', in_relation)
    INTO row_count;
    IF row_count <> 1 THEN
        RAISE EXCEPTION 'Write temporary relation must contain exactly one row; actual count=%', row_count;
    END IF;
    EXECUTE format('SELECT * FROM %s', in_relation)
    INTO STRICT in_row;
    RETURN in_row;
END;
$$ LANGUAGE plpgsql;


-- UNION bounds the walk even in legacy data. Lock the complete path so a stale
-- repeatable-read snapshot cannot accept two concurrent reparentings that form a cycle.
CREATE OR REPLACE FUNCTION a_parent_path_error(in_table text, in_ref uuid, parent_ref uuid,
    has_kind boolean, allow_missing boolean)
RETURNS text LANGUAGE plpgsql AS $$
DECLARE
    empty_bound constant uuid := '00000000-0000-0000-0000-00000000ffff';
    cyclic boolean;
    valid_path boolean;
    path_ids bigint[];
    covered boolean;
BEGIN
    IF parent_ref IS NULL OR parent_ref <= empty_bound THEN RETURN NULL; END IF;
    IF parent_ref = in_ref THEN RETURN 'Hierarchy cycle: an object cannot be its own parent'; END IF;
    -- Also used after a handler chooses a different parent. If an ancestor
    -- moved while we waited, validate the current path under the actual
    -- locks or refuse the expanded dependency before touching an unlocked row.
    path_ids:=a_hierarchy_keys(in_table,parent_ref);
    PERFORM a_tx_locks('{}',path_ids);
    EXECUTE format('WITH RECURSIVE ancestors(ref) AS (
        SELECT $1::uuid UNION SELECT p."parent$"::uuid FROM %1$I.%2$I p JOIN ancestors a ON p."ref$"=a.ref
        WHERE p."parent$"::uuid > $3),
        complete AS MATERIALIZED (SELECT bool_and(a_hierarchy_key(ref)=ANY($4)) FROM ancestors),
        locked AS MATERIALIZED (SELECT p."ref$", p."parent$", %3$s AS allowed
            FROM %1$I.%2$I p JOIN ancestors a ON p."ref$"=a.ref WHERE (SELECT * FROM complete) FOR SHARE OF p)
        SELECT (SELECT bool_or(ref=$2) FROM ancestors),
            coalesce(bool_and(allowed),true) AND (bool_or("parent$"::uuid <= $3)
                OR ($5 AND count(*) < (SELECT count(*) FROM ancestors))),
            (SELECT * FROM complete) FROM locked',
        current_schema(), in_table, CASE WHEN has_kind THEN 'p."is_group$"' ELSE 'true' END)
        INTO cyclic, valid_path, covered USING parent_ref, in_ref, empty_bound, path_ids, allow_missing;
    IF covered IS NOT TRUE THEN
        RAISE EXCEPTION 'The hierarchy changed during path validation. Retry the whole transaction.' USING ERRCODE='40001';
    END IF;
    IF cyclic THEN RETURN 'Hierarchy cycle: a descendant cannot be the parent'; END IF;
    IF valid_path IS DISTINCT FROM true THEN
        RETURN 'The parent must be an existing ' || CASE WHEN has_kind THEN 'folder' ELSE 'item' END || ' in a rooted hierarchy';
    END IF;
    RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION a_parent_path_error(text,uuid,uuid,boolean,boolean) FROM PUBLIC,r1_runtime;

-- Predefined hierarchies and other object families still require a root.
CREATE OR REPLACE FUNCTION a_parent_hierarchy_error(in_table text, in_ref uuid, parent_ref uuid, has_kind boolean)
RETURNS text LANGUAGE sql AS $$
    SELECT a_parent_path_error(in_table,in_ref,parent_ref,has_kind,false)
$$;

CREATE OR REPLACE FUNCTION a_lock_object_owner_error(in_owner_ref uuid, dependent_id text)
RETURNS text LANGUAGE plpgsql AS $$
DECLARE
    target_type_id text;
    target_typ a_type_typ;
    target_table name;
    exists_flag integer;
BEGIN
    target_type_id := a_www_persistent_type_id(in_owner_ref);
    SELECT tm.typ, tm.type_name INTO target_typ, target_table
      FROM a_type_map tm
     WHERE tm.id = target_type_id AND tm.t_typ = 't'
       AND tm.typ IN ('md_catalog', 'md_document', 'md_characteristic_type_plan', 'md_chart_of_accounts', 'md_exchange_plan', 'md_enum', 'md_site');
    IF target_table IS NULL THEN
        RETURN 'Owner object type is unavailable';
    END IF;
    IF target_typ IN ('md_enum', 'md_site') THEN
        -- Enumerations and sites are static published values: verify the value exists
        -- without acquiring deletion locks or writing to a_owner_membership.
        EXECUTE format('SELECT 1 FROM %I.%I WHERE "ref$" = $1', current_schema(), target_table)
            INTO exists_flag USING in_owner_ref;
        IF exists_flag IS NULL THEN
            RETURN 'Owner object does not exist';
        END IF;
        RETURN NULL;
    END IF;
    PERFORM a_tx_lock(a_tx_key(25,'master',to_jsonb(in_owner_ref)),true);
    EXECUTE format('SELECT 1 FROM %I.%I WHERE "ref$" = $1 FOR KEY SHARE', current_schema(), target_table)
        INTO exists_flag USING in_owner_ref;
    IF exists_flag IS NULL THEN
        -- A catalog used as a subaccount value accepts a typed owner
        -- before the owner itself arrives. Keep the lock and owner slot.
        IF target_typ='md_catalog' AND EXISTS (
            SELECT FROM a_accounting_coa_binding chart
            JOIN a_type_map dep ON dep.id=dependent_id AND dep.typ='md_catalog'
            WHERE chart.plan_type_id IS NOT NULL
              AND a_characteristic_binding('value_types',chart.plan_type_id) ? right(dep.id,4)
        ) THEN RETURN NULL; END IF;
        RETURN 'Owner object does not exist';
    END IF;
    RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION a_lock_object_owner_error(uuid,text) FROM PUBLIC, r1_runtime;

CREATE OR REPLACE FUNCTION a_object_hierarchy_error(in_type text, in_table text, in_ref uuid,
    in_candidate regclass, in_previous jsonb, in_load_mode boolean DEFAULT false,
    in_fields jsonb DEFAULT NULL, in_uploads integer[] DEFAULT NULL)
RETURNS text LANGUAGE plpgsql AS $$
DECLARE
    has_parent boolean;
    has_kind boolean;
    candidate_kind boolean;
    plan_type boolean;
    selected_type text;
    parent_ref uuid;
    invalid_field text;
    checks_sql text;
BEGIN
    SELECT coalesce(bool_or(field_id = '-6'), false), coalesce(bool_or(field_id = '-7'), false),
           coalesce(bool_or(field_id = '-5' AND owner_typ = 'md_characteristic_type_plan'), false)
      INTO has_parent, has_kind, plan_type FROM a_type_field_map WHERE owner_id = in_type AND field_id IN ('-6','-7','-5');
    -- Loading checks the type being assigned. It never inspects other
    -- objects or register values already referring to the definition.
    IF in_load_mode IS TRUE AND plan_type THEN
        IF in_candidate IS NULL THEN selected_type:=in_fields->>'type$';
        ELSE EXECUTE format('SELECT "type$"::text FROM %s',in_candidate) INTO STRICT selected_type;
        END IF;
        IF nullif(selected_type,'') IS NOT NULL AND NOT (a_characteristic_binding('value_types',in_type) ? selected_type)
        THEN RETURN 'Characteristic value type is not a member of the plan'; END IF;
    END IF;
    IF NOT (has_parent OR has_kind) THEN RETURN NULL; END IF;
    IF has_kind THEN
        IF in_candidate IS NULL THEN candidate_kind:=(in_fields->>'is_group$')::boolean;
        ELSE EXECUTE format('SELECT "is_group$" FROM %s', in_candidate) INTO STRICT candidate_kind;
        END IF;
        IF in_previous IS NOT NULL AND (in_previous ->> 'is_group$')::boolean IS DISTINCT FROM candidate_kind THEN
            RETURN 'An existing item cannot change between item and folder';
        END IF;
        -- A chart folder has no value type. An invalid assignment has
        -- already failed above, before normalization.
        IF candidate_kind AND plan_type THEN
            IF in_candidate IS NULL THEN
                in_fields:=in_fields||'{"type$":null}'::jsonb;
            ELSE
                EXECUTE format('UPDATE %s SET "type$"=NULL WHERE "type$" IS DISTINCT FROM NULL', in_candidate);
            END IF;
        END IF;
        IF in_load_mode IS TRUE AND plan_type THEN RETURN NULL; END IF;
        -- A catalog item and a folder expose different attributes even in load mode.
        SELECT string_agg(CASE WHEN f.use_for = CASE WHEN candidate_kind THEN 'for_item' ELSE 'for_folder' END
            THEN format('WHEN %I IS DISTINCT FROM NULL THEN %L', f.field_name,
                format('Field %s is unavailable for this kind of object', f.field_name))
            WHEN in_load_mode IS NOT TRUE AND (f.field_typ = 't' OR ft.t_typ NOT IN ('u','s'))
            THEN format('WHEN %I IS NOT DISTINCT FROM NULL THEN %L', f.field_name,
                format('Field %s requires a value for this kind of object', f.field_name)) END, ' ' ORDER BY f.attnum)
          INTO checks_sql FROM a_type_field_map f JOIN a_type_map ft ON ft.id=f.field_type_id
         WHERE f.owner_id = in_type AND f.use_for IN ('for_item','for_folder');
        IF checks_sql IS NOT NULL THEN
            IF in_candidate IS NULL THEN
                EXECUTE format('SELECT CASE %s END FROM jsonb_populate_record(NULL::%I.%I,$1)',
                    checks_sql,current_schema(),in_table) INTO invalid_field USING in_fields;
            ELSE
                EXECUTE format('SELECT CASE %s END FROM %s', checks_sql, in_candidate) INTO invalid_field;
            END IF;
            IF invalid_field IS NOT NULL THEN RETURN invalid_field; END IF;
        END IF;
        IF to_regclass('pg_temp.a_blob_upload') IS NOT NULL THEN
            SELECT f.field_name INTO invalid_field FROM pg_temp.a_blob_upload u
            JOIN a_type_field_map f ON f.owner_id=in_type AND f.field_id=u.field_id::text
            WHERE (u.candidate_rel=in_candidate OR in_candidate IS NULL
                   AND u.candidate_rel='pg_temp.a_blob_upload'::regclass AND u.field_id=ANY(in_uploads))
              AND f.use_for=CASE WHEN candidate_kind THEN 'for_item' ELSE 'for_folder' END
            ORDER BY f.attnum LIMIT 1;
            IF FOUND THEN RETURN format('Field %s is unavailable for this kind of object',invalid_field); END IF;
        END IF;
    END IF;
    IF in_load_mode IS TRUE OR NOT has_parent THEN RETURN NULL; END IF;
    IF in_candidate IS NULL THEN parent_ref:=(in_fields->>'parent$')::uuid;
    ELSE EXECUTE format('SELECT "parent$"::uuid FROM %s', in_candidate) INTO STRICT parent_ref;
    END IF;
    -- A chart may have a missing terminal parent. The path locks and
    -- cycle check include that reference, even on the first write.
    RETURN a_parent_path_error(in_table,in_ref,parent_ref,has_kind,
        EXISTS (SELECT FROM a_type_map WHERE id=in_type AND typ='md_chart_of_accounts'));
END;
$$;

CREATE OR REPLACE FUNCTION a_json_object_version_error(v bigint, inserting boolean, loading boolean)
RETURNS text LANGUAGE sql IMMUTABLE AS $$
    SELECT CASE WHEN (v IS NULL AND (loading IS NOT TRUE OR inserting)) OR v<0
        THEN 'Object version must be a non-negative integer'
        WHEN inserting AND v<>0 THEN 'New object version must be 0' END
$$;
REVOKE ALL ON FUNCTION a_json_object_version_error(bigint,boolean,boolean) FROM PUBLIC,r1_runtime;

DROP PROCEDURE IF EXISTS a_save_object_row CASCADE;

CREATE PROCEDURE a_save_object_row(
    IN ctx a_ctx,
    INOUT result a_result,
    IN in_table_id text,
    IN in_is_insert boolean,
    INOUT in_actual_ref uuid,
    IN in_expected_version bigint,
    IN in_data_row record,
    IN in_characteristic_changes jsonb DEFAULT NULL,
    IN in_params jsonb DEFAULT NULL,
    IN in_load_mode boolean DEFAULT false,
    IN in_document_write_mode text DEFAULT NULL,
    IN in_uploads integer[] DEFAULT NULL
)
AS
$$
DECLARE
    r_type record;
    r_ref_field record;
    r_version_field record;
    r_field record;
    col_sqls text[];
    update_sqls text[] := '{}';
    sql_cmd text;
    row_exists boolean;
    saved_ref uuid;
    saved_version numeric;
    affected_rows bigint;
    trigger_name text;
    before_write_ctx a_before_write_ctx;
    blob_deletions integer[];
    on_write_ctx a_on_write_ctx;
    handler record;
    stored record;
    stored_row record;
    write_state jsonb := '{}'::jsonb;
    previous_fields jsonb;
    previous_columns text;
    data_ref uuid;
    data_version numeric;
    stored_data_snapshot jsonb;
    expected_operation text;
    object_binding jsonb;
    audit_presentation text;
    audit_presentation_before text;
    posting_field text;
    marked_and_posted boolean;
    document_rules jsonb;
    requested_mode text;
    document_mode text;
    previous_mark boolean;
    visible_posted boolean;
    subscribers_left integer;
    old_posted boolean;
    new_posted boolean;
    new_mark boolean;
    hierarchy_error text;
    has_parent boolean;
    has_owner boolean;
    candidate_parent uuid;
    candidate_owner uuid;
    owner_error text;
    numbered_candidate jsonb;
    assigned_load_ref boolean := in_load_mode IS TRUE AND NOT in_is_insert;
    bind_version boolean;
    version_error text;
    current_version bigint;
    current_tid tid;
    read_tid tid;
    read_rows jsonb;
    stale_instance boolean := false;
    save_refused boolean := false;
    candidate_source text;
    -- Keep the physical composite intact, especially nested arrays and
    -- discriminated values. Apply only platform-owned column overrides.
    changes jsonb := '{}'::jsonb;
    exchange_fields jsonb;
BEGIN
    IF result.failed THEN RETURN; END IF;
    CALL a_exchange_barrier();
    IF in_table_id = '1f830' THEN
        RAISE EXCEPTION 'Event-log entries cannot be written through the object pipeline';
    END IF;
    IF in_data_row IS NOT DISTINCT FROM NULL THEN
        call a_log_error(result.msg, result.failed, 'Typed candidate is not initialized');
        RETURN;
    END IF;

    SELECT tm.id,
           tm.t_typ,
           tm.typ,
           tm.type_name,
           tm.before_write, tm.numbering_scope, tm.numbering_series_id, tm.auto_numbering, tm.check_unique,
           tm.on_write
    INTO r_type
    FROM a_type_map tm
    WHERE tm.id = in_table_id
      AND tm.t_typ = 't' AND tm.typ IS DISTINCT FROM 'md_enum';

    IF NOT FOUND THEN
        call a_log_error(result.msg, result.failed, 'Writable table type not found. table_id=' || in_table_id);
        RETURN;
    END IF;

    SELECT EXISTS (SELECT FROM a_type_field_map WHERE owner_id=in_table_id AND field_id='-6'),
           EXISTS (SELECT FROM a_type_field_map WHERE owner_id=in_table_id AND field_id='-8' AND field_name='owner$')
        INTO has_parent,has_owner;

    SELECT f.field_name,
           tm.type_name AS ref_type_name
    INTO r_ref_field
    FROM a_type_field_map f
    JOIN a_type_map tm ON tm.id = f.field_type_id
    WHERE f.owner_id = in_table_id
      AND f.field_name = 'ref$';

    IF NOT FOUND THEN
        call a_log_error(result.msg, result.failed, 'Ref field not found for table_id=' || in_table_id);
        RETURN;
    END IF;

    SELECT f.field_name,
           tm.type_name AS version_type_name
    INTO r_version_field
    FROM a_type_field_map f
    JOIN a_type_map tm ON tm.id = f.field_type_id
    WHERE f.owner_id = in_table_id
      AND f.field_name = 'version$';

    IF NOT FOUND THEN
        call a_log_error(result.msg, result.failed, 'Version field not found for table_id=' || in_table_id);
        RETURN;
    END IF;

    SELECT array_agg(format('%I', f.field_name) ORDER BY f.attnum)
    INTO col_sqls
    FROM a_type_field_map f
    WHERE f.owner_id = in_table_id
      AND f.field_name <> 'predefined_name$';

    FOR r_field IN
        SELECT f.field_name
        FROM a_type_field_map f
        WHERE f.owner_id = in_table_id
          AND f.field_name NOT IN ('ref$', 'predefined_name$')
        ORDER BY f.attnum
    LOOP
        update_sqls := update_sqls || CASE
            WHEN r_field.field_name = r_version_field.field_name AND r_type.typ='md_exchange_plan'
                THEN format('%1$I = %2$I.a_exchange_next_version(target.%1$I)', r_version_field.field_name, current_schema())
            WHEN r_field.field_name = r_version_field.field_name
                THEN format('%1$I = target.%1$I + 1', r_version_field.field_name)
            ELSE format('%1$I = source.%1$I', r_field.field_name)
        END;
    END LOOP;

    IF pg_typeof(in_data_row)<>format('%I.%I',current_schema(),r_type.type_name)::regtype THEN
        RAISE EXCEPTION 'Unexpected object candidate type';
    END IF;
    -- Bind the physical type on each call. A session can save unrelated types.
    EXECUTE 'SELECT ($1)."ref$",($1)."version$",to_jsonb($1)'
        INTO STRICT data_ref,data_version,numbered_candidate USING in_data_row;
    version_error:=a_json_object_version_error(in_expected_version,in_is_insert,in_load_mode);
    IF version_error IS NOT NULL THEN
        CALL a_log_error(result.msg,result.failed,version_error);
        RETURN;
    END IF;
    candidate_source:='(SELECT ($3).*)';

    IF in_actual_ref IS NULL OR right(in_actual_ref::text, 4) <> right(in_table_id, 4)
       OR in_actual_ref <= '00000000-0000-0000-0000-00000000ffff'::uuid THEN
        CALL a_log_error(result.msg, result.failed, 'Object save requires a non-empty reference of the declared type');
        RETURN;
    END IF;
    -- A deletion may be waiting for this object's key while holding
    -- its owner. Pin the proposed owner before taking the object key.
    IF has_owner AND in_load_mode IS NOT TRUE THEN
        candidate_owner:=(numbered_candidate->>'owner$')::uuid;
        IF candidate_owner > '00000000-0000-0000-0000-00000000ffff'::uuid THEN
            PERFORM a_tx_lock(a_tx_key(25,'master',to_jsonb(candidate_owner)),true);
        END IF;
    END IF;
    CALL a_exchange_object(in_table_id,in_actual_ref,in_load_mode,in_is_insert OR assigned_load_ref);
    IF r_type.typ IN ('md_chart_of_accounts','md_characteristic_type_plan') THEN
        CALL a_accounting_lock_dependencies(in_table_id,false);
    END IF;
    IF has_parent THEN
        IF in_load_mode IS NOT TRUE THEN
            candidate_parent:=(numbered_candidate->>'parent$')::uuid;
        END IF;
        PERFORM a_tx_locks(ARRAY[a_hierarchy_key(in_actual_ref)],a_hierarchy_keys(r_type.type_name,candidate_parent));
    END IF;
    CALL a_lock_written_object(in_table_id,in_actual_ref);
    IF assigned_load_ref THEN
        -- A row lock alone cannot serialize two first deliveries of the same identity.
        PERFORM a_tx_lock(hashtextextended(current_schema() || ':load:' || in_actual_ref::text, 0));
        EXECUTE format('SELECT "version$",ctid FROM %I.%I WHERE "ref$" = $1 FOR UPDATE', current_schema(), r_type.type_name)
            INTO current_version,current_tid USING in_actual_ref;
        GET DIAGNOSTICS affected_rows = ROW_COUNT;
        in_is_insert := affected_rows = 0;
        SELECT r.snapshot,r.read_tid INTO read_rows,read_tid FROM a_exchange_object_read(in_table_id) r;
        bind_version:=read_rows IS NOT NULL OR in_is_insert OR in_expected_version IS NULL;
        IF read_rows IS NOT NULL THEN
            -- The receive callback saw a particular instance (or a new object).
            -- A nested save can make it stale, even within this transaction.
            stale_instance := read_tid IS DISTINCT FROM current_tid;
            in_is_insert := read_rows='[]';
            in_expected_version := coalesce((read_rows->0->>'version$')::bigint,0);
        ELSIF in_is_insert OR in_expected_version IS NULL THEN
            in_expected_version := CASE WHEN in_is_insert THEN 0 ELSE current_version END;
        END IF;
        IF bind_version AND data_version IS DISTINCT FROM in_expected_version THEN
            changes:=jsonb_build_object('version$',in_expected_version);
            data_version:=in_expected_version;
        END IF;
    END IF;
    expected_operation := CASE WHEN in_is_insert THEN 'insert' ELSE 'update' END;

    IF r_type.typ='md_document' THEN
        SELECT rules INTO document_rules FROM a_accounting_document_binding WHERE type_id=in_table_id;
    END IF;
    object_binding := a_characteristic_binding('object', in_table_id);
    <<write_pipeline>>
    BEGIN
        IF stale_instance THEN
            -- Reuse the exchange reader's pre-existing instance until conflict handling below.
            previous_fields := read_rows->0;
            IF NOT in_is_insert THEN
                EXECUTE format('SELECT %1$I.presentation(jsonb_populate_record(NULL::%1$I.%2$I,$1))::text',
                    current_schema(), r_type.type_name) INTO STRICT audit_presentation_before USING previous_fields;
            END IF;
        ELSIF NOT in_is_insert THEN
            -- Read the old presentation and only the values used by the runtime
            -- under the same lock. Never copy application rows or table sections.
            SELECT string_agg(format('p.%I', f.field_name), ', ' ORDER BY f.attnum)
              INTO previous_columns FROM a_type_field_map f
             WHERE f.owner_id=in_table_id AND (
                f.field_name IN ('ref$','parent$','owner$','is_group$')
                OR f.field_type_typ='md_blob'
                OR (r_type.typ='md_document' AND f.field_name IN ('is_deleted$','posted$','is_logged$'))
                OR (r_type.typ='md_characteristic_type_plan' AND f.field_name='type$')
                OR (r_type.typ='md_exchange_plan' AND f.field_name IN
                    ('code$','sent_no$','received_no$','exchange_date$'))
                OR f.field_name IN (SELECT b->>'plan_type_field' FROM
                    jsonb_array_elements(a_characteristic_bindings('definition',in_table_id)) b)
                OR f.field_name=object_binding #>> '{applicability,object_kind}'
                OR f.field_name IN (SELECT m->>'object_field' FROM
                    jsonb_array_elements(object_binding #> '{applicability,matches}') m)
             );
            EXECUTE format('SELECT %1$I.presentation(p)::text,
                (SELECT to_jsonb(fields) FROM (SELECT %3$s) fields)
                FROM %1$I.%2$I p WHERE p."ref$"=$1 FOR UPDATE',
                current_schema(), r_type.type_name, previous_columns)
                INTO audit_presentation_before,previous_fields USING in_actual_ref;
            GET DIAGNOSTICS affected_rows = ROW_COUNT;
            IF affected_rows <> 1 THEN
                call a_log_error(result.msg, result.failed, 'Update failed: row not found or identity is not unique. ref=' || in_actual_ref::text);
                EXIT write_pipeline;
            END IF;
        END IF;

        CALL a_blob_candidate(in_table_id,previous_fields,false,numbered_candidate,in_uploads,changes);
        IF changes<>'{}' THEN numbered_candidate:=numbered_candidate||changes; END IF;
        hierarchy_error := a_object_hierarchy_error(in_table_id,r_type.type_name,in_actual_ref,
            NULL,previous_fields,in_load_mode IS TRUE,numbered_candidate,in_uploads);
        IF hierarchy_error IS NOT NULL THEN
            CALL a_log_error(result.msg, result.failed, hierarchy_error);
            EXIT write_pipeline;
        END IF;


        IF r_type.typ='md_characteristic_type_plan' AND (numbered_candidate->>'is_group$')::boolean
           AND numbered_candidate->>'type$' IS NOT NULL THEN
            changes:=changes||'{"type$":null}'::jsonb;
            numbered_candidate:=numbered_candidate||changes;
        END IF;
        CALL a_exchange_begin_scope(ctx,in_table_id,in_load_mode,jsonb_build_object('-1',in_actual_ref));
        IF r_type.typ='md_exchange_plan' THEN
            exchange_fields:=numbered_candidate;
            CALL a_exchange_check_node(in_table_id,in_actual_ref,previous_fields,NULL,'start',numbered_candidate);
            IF numbered_candidate IS DISTINCT FROM exchange_fields THEN
                changes:=changes||jsonb_build_object('sent_no$',numbered_candidate->'sent_no$',
                    'received_no$',numbered_candidate->'received_no$','predefined_name$',numbered_candidate->'predefined_name$');
            END IF;
        END IF;
        before_write_ctx.operation := expected_operation;
        before_write_ctx.type_id := in_table_id;
        before_write_ctx.ref := in_actual_ref;
        before_write_ctx.expected_version := in_expected_version;
        before_write_ctx.params := in_params;
        before_write_ctx.load_mode := in_load_mode IS TRUE;

        IF data_ref IS DISTINCT FROM in_actual_ref THEN
            call a_log_error(result.msg, result.failed, 'Candidate object ref does not match the save identity');
            EXIT write_pipeline;
        END IF;
        IF data_version IS DISTINCT FROM in_expected_version THEN
            call a_log_error(result.msg, result.failed, 'Candidate object version does not match the expected version');
            EXIT write_pipeline;
        END IF;

        IF r_type.typ = 'md_document' THEN
            SELECT f.field_name INTO posting_field FROM a_type_field_map f
            WHERE f.owner_id = in_table_id AND f.field_type_typ = 'md_boolean'
              AND (f.field_name = 'posted$' OR (f.field_name = 'is_logged$' AND f.field_id = '-10'))
              AND EXISTS (SELECT FROM a_type_field_map d WHERE d.owner_id = in_table_id
                  AND d.field_name = 'is_deleted$' AND d.field_id = '-9')
            ORDER BY (f.field_id = '-10') DESC LIMIT 1;
        END IF;
        -- The legacy parameter belongs only to documents with posting events.
        IF document_rules IS NOT NULL AND jsonb_typeof(in_params)='object' AND in_params ? 'document_write_mode' THEN
            IF in_document_write_mode IS NOT NULL OR jsonb_typeof(in_params->'document_write_mode') <> 'string' THEN
                CALL a_log_error(result.msg,result.failed,'Expected a single document write mode');
                EXIT write_pipeline;
            END IF;
            in_document_write_mode:=in_params->>'document_write_mode';
        END IF;
        IF in_document_write_mode IS NOT NULL AND
            (posting_field IS NULL OR in_document_write_mode NOT IN ('save','post','undo')) THEN
            CALL a_log_error(result.msg,result.failed,'Invalid document write mode or object type');
            EXIT write_pipeline;
        END IF;
        IF document_rules IS NOT NULL OR in_document_write_mode IS NOT NULL THEN
            IF posting_field IS NULL THEN RAISE EXCEPTION 'Posting field is missing for %',in_table_id; END IF;
            old_posted:=CASE WHEN in_is_insert THEN false ELSE (previous_fields->>posting_field)::boolean END;
            new_posted:=(numbered_candidate->>posting_field)::boolean;
            new_mark:=(numbered_candidate->>'is_deleted$')::boolean;
            -- Keep the original command separate. Removing a transient mark restores it.
            requested_mode:=coalesce(in_document_write_mode,
                CASE WHEN in_load_mode IS TRUE THEN 'save'
                     WHEN old_posted AND NOT new_posted THEN 'undo'
                     WHEN NOT old_posted AND new_posted THEN 'post' ELSE 'save' END);
            document_mode:=requested_mode;
            IF in_load_mode IS TRUE AND document_mode<>'save' THEN
                CALL a_log_error(result.msg,result.failed,'This action cannot be performed during data loading');
                EXIT write_pipeline;
            ELSIF new_mark AND (document_mode='post' OR in_load_mode IS TRUE AND new_posted) THEN
                CALL a_log_error(result.msg,result.failed,'A document marked for deletion cannot be posted.');
                EXIT write_pipeline;
            END IF;
            IF in_load_mode IS NOT TRUE THEN
                IF old_posted AND new_mark THEN document_mode:='undo'; END IF;
                -- With posting events BeforeWrite sees the original flag. Other
                -- documents keep their ordinary candidate-visible semantics.
                new_posted:=CASE WHEN document_rules IS NOT NULL THEN old_posted
                    WHEN document_mode='post' THEN true WHEN document_mode='undo' THEN false ELSE old_posted END;
                changes:=changes||jsonb_build_object(posting_field,new_posted);
                numbered_candidate:=numbered_candidate||changes;
            END IF;
            before_write_ctx.document_mode:=document_mode;
            IF document_rules IS NOT NULL THEN
                before_write_ctx.sets:=ARRAY(SELECT ROW(value,'[]'::jsonb,false,false,'{}'::jsonb)::a_document_set
                    FROM jsonb_array_elements_text(document_rules->'registers') WITH ORDINALITY ORDER BY ordinality);
            END IF;
        ELSIF posting_field IS NOT NULL AND in_load_mode IS NOT TRUE THEN
            marked_and_posted:=(numbered_candidate->>'is_deleted$')::boolean AND (numbered_candidate->>posting_field)::boolean;
            IF marked_and_posted THEN
                IF (previous_fields ->> posting_field)::boolean AND
                    NOT coalesce((previous_fields ->> 'is_deleted$')::boolean, false) THEN
                    changes:=changes||jsonb_build_object(posting_field,false);
                    numbered_candidate:=numbered_candidate||changes;
                ELSE
                    CALL a_log_error(result.msg, result.failed, 'A document marked for deletion cannot be posted.');
                    EXIT write_pipeline;
                END IF;
            END IF;
        END IF;
        call a_log_debug(result.msg, ctx.is_debug, 'execute BeforeWrite trigger chain');
        subscribers_left:=cardinality(r_type.before_write);
        FOREACH trigger_name IN ARRAY r_type.before_write
        LOOP
            subscribers_left:=subscribers_left-1;
            before_write_ctx.is_last:=subscribers_left=0;
            IF trigger_name !~ '^event_[a-z][a-z0-9_$]*$' THEN
                call a_log_error(result.msg, result.failed, 'Invalid BeforeWrite trigger procedure name: ' || trigger_name);
                EXIT write_pipeline;
            END IF;
            -- Each subscriber receives the row returned by its predecessor.
            -- Only the writer may override version and posting state.
            IF changes<>'{}' THEN
                EXECUTE 'SELECT jsonb_populate_record($1,$2) AS candidate' INTO STRICT handler USING in_data_row,changes;
                in_data_row:=handler.candidate;
                changes:='{}';
            END IF;
            before_write_ctx.write_state := write_state;
            EXECUTE format('SELECT * FROM %I.a_before_write_trigger_dispatch($1,$2,$3,$4,$5)',current_schema())
                INTO STRICT handler USING trigger_name,ctx,result,before_write_ctx,in_data_row;
            result := handler.result;
            write_state := handler.write_state;
            before_write_ctx.sets := handler.sets;
            in_data_row := handler.in_object_row;
            IF in_data_row IS NOT DISTINCT FROM NULL THEN
                CALL a_log_error(result.msg,result.failed,'BeforeWrite must return one candidate. trigger='||trigger_name);
                EXIT write_pipeline;
            END IF;
            EXECUTE 'SELECT ($1)."ref$",($1)."version$",to_jsonb($1)'
                INTO STRICT data_ref,data_version,numbered_candidate USING in_data_row;
            IF data_ref IS DISTINCT FROM in_actual_ref THEN
                IF NOT in_is_insert THEN
                    call a_log_error(result.msg, result.failed, 'BeforeWrite cannot change an existing object ref. trigger=' || trigger_name);
                    EXIT write_pipeline;
                END IF;
                IF assigned_load_ref OR r_type.typ='md_exchange_plan' THEN
                    call a_log_error(result.msg, result.failed, 'BeforeWrite cannot change a preallocated load ref. trigger=' || trigger_name);
                    EXIT write_pipeline;
                END IF;
                IF data_ref IS NULL
                   OR right(data_ref::text, 4) <> right(in_table_id, 4)
                   OR replace(data_ref::text, '-', '') = repeat('0', 28) || right(in_table_id, 4) THEN
                    call a_log_error(result.msg, result.failed, 'BeforeWrite requires a non-empty ref of the new object type. trigger=' || trigger_name);
                    EXIT write_pipeline;
                END IF;
                -- Insert remains insert: a conflicting key is rejected by the physical PK.
                -- Following handlers and all downstream owners use the selected identity.
                CALL a_exchange_object(in_table_id,data_ref,in_load_mode,true);
                IF has_parent THEN PERFORM a_tx_lock(a_hierarchy_key(data_ref)); END IF;
                CALL a_lock_written_object(in_table_id,data_ref);
                in_actual_ref := data_ref;
                before_write_ctx.ref := data_ref;
            END IF;
            IF data_version IS DISTINCT FROM in_expected_version THEN
                call a_log_error(result.msg, result.failed, 'BeforeWrite changed the candidate object version. trigger=' || trigger_name);
                EXIT write_pipeline;
            END IF;

            IF result.failed THEN EXIT write_pipeline; END IF;
            IF handler.clear_blobs IS DISTINCT FROM before_write_ctx.clear_blobs THEN
                CALL a_request_blob_deletions(in_table_id,in_actual_ref,previous_fields,in_uploads,
                    before_write_ctx.clear_blobs,handler.clear_blobs,numbered_candidate,blob_deletions,changes);
                before_write_ctx.clear_blobs:=handler.clear_blobs;
                numbered_candidate:=numbered_candidate||changes;
            END IF;
            IF handler.document_mode IS DISTINCT FROM before_write_ctx.document_mode THEN
                -- Only an earlier BeforeWrite may change the command. The last
                -- subscriber checks permissions and locks for the final action.
                IF requested_mode IS NULL OR in_load_mode IS TRUE OR handler.document_mode IS NULL
                        OR handler.document_mode NOT IN ('save','post','undo') THEN
                    CALL a_log_error(result.msg,result.failed,'Invalid BeforeWrite document mode. trigger='||trigger_name);
                    EXIT write_pipeline;
                ELSIF before_write_ctx.is_last THEN
                    CALL a_log_error(result.msg,result.failed,'Change the document mode before the final BeforeWrite check.');
                    EXIT write_pipeline;
                END IF;
                requested_mode:=handler.document_mode;
            END IF;
            IF requested_mode IS NOT NULL AND in_load_mode IS NOT TRUE THEN
                -- Re-evaluate between subscribers, including after the final guard.
                -- No handler is replayed. The final subscriber cannot authorize one
                -- action and leave a different deletion mark for the writer.
                previous_mark:=new_mark;
                new_mark:=(numbered_candidate->>'is_deleted$')::boolean;
                visible_posted:=(numbered_candidate->>posting_field)::boolean;
                IF requested_mode='post' AND new_mark THEN
                    CALL a_log_error(result.msg,result.failed,'A document marked for deletion cannot be posted.');
                    EXIT write_pipeline;
                END IF;
                IF before_write_ctx.is_last AND new_mark IS DISTINCT FROM previous_mark THEN
                    CALL a_log_error(result.msg,result.failed,'Change the deletion mark before the final BeforeWrite check.');
                    EXIT write_pipeline;
                END IF;
                document_mode:=CASE WHEN old_posted AND new_mark THEN 'undo' ELSE requested_mode END;
                before_write_ctx.document_mode:=document_mode;
                new_posted:=CASE WHEN document_rules IS NOT NULL THEN old_posted
                    WHEN document_mode='post' THEN true WHEN document_mode='undo' THEN false ELSE old_posted END;
                IF visible_posted IS DISTINCT FROM new_posted THEN
                    changes:=changes||jsonb_build_object(posting_field,new_posted);
                    numbered_candidate:=numbered_candidate||changes;
                END IF;
            END IF;
        END LOOP;

        IF stale_instance THEN
            CALL a_log_error(result.msg, result.failed, CASE WHEN read_rows='[]'
                THEN 'An object with this reference already exists.'
                ELSE 'Object changed or deleted after reading.' END);
            EXIT write_pipeline;
        END IF;
        IF cardinality(r_type.before_write) > 0 THEN
            hierarchy_error := a_object_hierarchy_error(in_table_id,r_type.type_name,in_actual_ref,
                NULL,previous_fields,in_load_mode IS TRUE,numbered_candidate,in_uploads);
            IF r_type.typ='md_characteristic_type_plan' AND (numbered_candidate->>'is_group$')::boolean
               AND numbered_candidate->>'type$' IS NOT NULL THEN
                changes:=changes||'{"type$":null}'::jsonb;
                numbered_candidate:=numbered_candidate||changes;
            END IF;
            IF hierarchy_error IS NOT NULL THEN
                CALL a_log_error(result.msg, result.failed, hierarchy_error);
                EXIT write_pipeline;
            END IF;
        END IF;
        -- Loading accepts an empty typed owner and an undefined owner
        -- for a reference union. The declared field still limits its types.
        IF has_owner AND in_load_mode IS NOT TRUE THEN
            candidate_owner:=(numbered_candidate->>'owner$')::uuid;
            IF candidate_owner IS NULL OR candidate_owner <= '00000000-0000-0000-0000-00000000ffff'::uuid THEN
                CALL a_log_error(result.msg, result.failed, 'Owner must be filled for a subordinate object');
                EXIT write_pipeline;
            END IF;
            IF in_is_insert OR candidate_owner IS DISTINCT FROM (previous_fields ->> 'owner$')::uuid THEN
                owner_error := a_lock_object_owner_error(candidate_owner,in_table_id);
                IF owner_error IS NOT NULL THEN
                    CALL a_log_error(result.msg, result.failed, owner_error);
                    EXIT write_pipeline;
                END IF;
            END IF;
        END IF;
        IF document_mode IS NOT NULL AND in_load_mode IS NOT TRUE THEN
            IF document_mode='undo' AND document_rules IS NOT NULL THEN
                IF changes<>'{}' THEN
                    EXECUTE 'SELECT jsonb_populate_record($1,$2) AS candidate' INTO STRICT handler USING in_data_row,changes;
                    in_data_row:=handler.candidate;
                    changes:='{}';
                END IF;
                CALL a_document_accounting_event(ctx,result,'undo',document_rules,in_table_id,
                    in_actual_ref,NOT in_is_insert,write_state,in_data_row,in_params,before_write_ctx.sets);
                IF result.failed THEN EXIT write_pipeline; END IF;
            END IF;
            new_posted:=CASE document_mode WHEN 'post' THEN true WHEN 'undo' THEN false ELSE old_posted END;
            changes:=changes||jsonb_build_object(posting_field,new_posted);
            numbered_candidate:=numbered_candidate||changes;
        END IF;
        -- A loaded document reaches BeforeWrite unchanged. Check the
        -- resulting document even when no subscriber is installed.
        IF in_load_mode IS TRUE AND r_type.typ='md_document' THEN
            IF (numbered_candidate->>'date$')::timestamp=timestamp '0001-01-01' THEN
                CALL a_log_error(result.msg, result.failed, 'Document date cannot be empty');
                EXIT write_pipeline;
            END IF;
        END IF;
        IF posting_field IS NOT NULL AND (in_load_mode IS TRUE OR cardinality(r_type.before_write) > 0) THEN
            marked_and_posted:=(numbered_candidate->>'is_deleted$')::boolean AND (numbered_candidate->>posting_field)::boolean;
            IF marked_and_posted THEN
                CALL a_log_error(result.msg, result.failed, 'A document marked for deletion cannot be posted.');
                EXIT write_pipeline;
            END IF;
        END IF;
        IF in_load_mode IS NOT TRUE THEN
            CALL a_validate_characteristic_definition(in_table_id, in_actual_ref, NULL, previous_fields, numbered_candidate);
            CALL a_number_candidate(in_table_id, in_actual_ref, NULL, numbered_candidate);
            IF r_type.auto_numbering AND numbered_candidate ? 'code$' THEN
                changes:=changes||jsonb_build_object('code$',numbered_candidate->'code$');
            END IF;
        END IF;
        IF r_type.auto_numbering OR r_type.check_unique THEN
            IF in_load_mode THEN
                PERFORM a_lock_number_change(in_actual_ref,a_number_value(in_table_id,in_actual_ref,r_type.numbering_series_id,
                    a_number_scope(r_type.numbering_scope,numbered_candidate),numbered_candidate),false);
            END IF;
        END IF;
        IF cardinality(r_type.before_write)>0 THEN
            CALL a_blob_candidate(in_table_id,previous_fields,true,numbered_candidate,in_uploads||blob_deletions,changes);
        END IF;
        IF changes<>'{}' THEN
            candidate_source:='jsonb_populate_record($3,$4)';
        END IF;
        IF r_type.typ='md_exchange_plan' THEN
            CALL a_exchange_check_node(in_table_id,in_actual_ref,previous_fields,NULL,'candidate',numbered_candidate);
        END IF;

        IF has_parent THEN
            candidate_parent:=(numbered_candidate->>'parent$')::uuid;
            IF candidate_parent > '00000000-0000-0000-0000-00000000ffff'::uuid
                AND candidate_parent IS DISTINCT FROM (previous_fields ->> 'parent$')::uuid THEN
                INSERT INTO a_hierarchy_membership(parent,slot) VALUES(candidate_parent,a_tx_seat())
                    ON CONFLICT (parent,slot) DO UPDATE SET slot=excluded.slot
                    WHERE a_hierarchy_membership.xmin <> pg_current_xact_id()::xid;
            END IF;
        END IF;
        IF in_load_mode IS NOT TRUE AND candidate_owner IS NOT NULL
            AND (in_is_insert OR candidate_owner IS DISTINCT FROM (previous_fields ->> 'owner$')::uuid)
            AND EXISTS (
                SELECT FROM a_type_map tm
                 WHERE tm.id = a_www_persistent_type_id(candidate_owner)
                   AND tm.t_typ = 't'
                   AND tm.typ IN ('md_catalog', 'md_document', 'md_characteristic_type_plan', 'md_chart_of_accounts', 'md_exchange_plan')
            ) THEN
            INSERT INTO a_owner_membership(owner, slot) VALUES (candidate_owner,a_tx_seat())
                ON CONFLICT (owner, slot) DO UPDATE SET slot = excluded.slot
                WHERE a_owner_membership.xmin <> pg_current_xact_id()::xid;
        END IF;
        IF in_is_insert THEN
            sql_cmd := format(
                'INSERT INTO %I.%I (%s) SELECT %s FROM %s RETURNING %I, %I',
                current_schema(),
                r_type.type_name,
                array_to_string(col_sqls, ', '),
                array_to_string(col_sqls, ', '),
                candidate_source,
                r_ref_field.field_name,
                r_version_field.field_name
            );
            EXECUTE sql_cmd INTO saved_ref, saved_version USING in_actual_ref, in_expected_version, in_data_row, changes;
        ELSE
            sql_cmd := format(
                'UPDATE %I.%I AS target SET %s FROM %s AS source WHERE target.%I = $1::%I AND target.%I = $2::%I RETURNING target.%I, target.%I',
                current_schema(),
                r_type.type_name,
                array_to_string(update_sqls, ', '),
                candidate_source,
                r_ref_field.field_name,
                r_ref_field.ref_type_name,
                r_version_field.field_name,
                r_version_field.version_type_name,
                r_ref_field.field_name,
                r_version_field.field_name
            );
            EXECUTE sql_cmd USING in_actual_ref, in_expected_version, in_data_row, changes INTO saved_ref, saved_version;
            GET DIAGNOSTICS affected_rows = ROW_COUNT;

            IF affected_rows > 1 THEN
                RAISE EXCEPTION 'Optimistic update affected multiple rows. table_id=%, ref=%', in_table_id, in_actual_ref;
            END IF;
            IF affected_rows = 0 THEN
                sql_cmd := format(
                    'SELECT EXISTS(SELECT 1 FROM %I.%I WHERE %I = $1::%I)',
                    current_schema(),
                    r_type.type_name,
                    r_ref_field.field_name,
                    r_ref_field.ref_type_name
                );
                EXECUTE sql_cmd USING in_actual_ref INTO row_exists;
                IF row_exists THEN
                    call a_log_error(result.msg, result.failed, 'Object was changed by another session. Reload or cancel.');
                ELSE
                    call a_log_error(result.msg, result.failed, 'Update failed: row not found. ref=' || in_actual_ref::text);
                END IF;
                EXIT write_pipeline;
            END IF;
        END IF;

        -- Keep a typed snapshot for subscribers. A nested save cannot change
        -- this call's value, including for a recursive save of the same ref.
        EXECUTE format('SELECT r AS typed, to_jsonb(r) AS fields FROM %I.%I r WHERE ref$=$1',
            current_schema(),r_type.type_name) INTO stored USING saved_ref;
        GET DIAGNOSTICS affected_rows = ROW_COUNT;
        IF affected_rows <> 1 THEN
            CALL a_log_error(result.msg,result.failed,'Stored object snapshot could not be loaded after physical write');
            EXIT write_pipeline;
        END IF;
        stored_row:=stored.typed;
        stored_data_snapshot:=stored.fields;

        IF r_type.auto_numbering OR r_type.check_unique THEN
            IF a_number_value(in_table_id,in_actual_ref,r_type.numbering_series_id,
                    a_number_scope(r_type.numbering_scope,numbered_candidate),numbered_candidate) IS DISTINCT FROM
                a_number_value(in_table_id,saved_ref,r_type.numbering_series_id,
                    a_number_scope(r_type.numbering_scope,stored_data_snapshot),stored_data_snapshot) THEN
                RAISE EXCEPTION 'Stored object number differs from the checked candidate';
            END IF;
            CALL a_sync_stored_object_number(in_table_id,saved_ref,stored_data_snapshot);
        END IF;
        IF cardinality(blob_deletions)>0 THEN
            CALL a_store_blob_deletions(in_actual_ref,blob_deletions,in_uploads);
        END IF;
        CALL a_blob_store(in_table_id,in_actual_ref,stored_data_snapshot,in_uploads);
        IF r_type.typ = 'md_chart_of_accounts' THEN
            CALL a_accounting_validate_and_sync_coa_row(in_table_id, saved_ref, previous_fields, stored_data_snapshot, in_load_mode IS TRUE);
        ELSIF r_type.typ = 'md_characteristic_type_plan'
           AND (previous_fields->'type$') IS DISTINCT FROM (stored_data_snapshot->'type$') THEN
            -- The old definition disappears. Defer the branch check so
            -- replacement sets may follow this edit in the same transaction.
            CALL a_accounting_removed(in_table_id,saved_ref);
        END IF;

        IF object_binding IS NOT NULL OR in_characteristic_changes IS NOT NULL THEN
            CALL a_write_object_characteristics(ctx, result, object_binding, saved_ref,
                previous_fields, stored_data_snapshot, in_characteristic_changes);
            IF result.failed THEN EXIT write_pipeline; END IF;
        END IF;

        on_write_ctx.operation := expected_operation;
        on_write_ctx.type_id := in_table_id;
        on_write_ctx.ref := in_actual_ref;
        on_write_ctx.expected_version := in_expected_version;
        on_write_ctx.params := in_params;
        on_write_ctx.load_mode := in_load_mode IS TRUE;
        on_write_ctx.document_mode := document_mode;
        on_write_ctx.sets := before_write_ctx.sets;

        call a_log_debug(result.msg, ctx.is_debug, 'execute OnWrite trigger chain');
        FOREACH trigger_name IN ARRAY r_type.on_write
        LOOP
            IF trigger_name !~ '^event_[a-z][a-z0-9_$]*$' THEN
                call a_log_error(result.msg, result.failed, 'Invalid OnWrite trigger procedure name: ' || trigger_name);
                EXIT write_pipeline;
            END IF;
            on_write_ctx.write_state := write_state;
            EXECUTE format('SELECT * FROM %I.a_on_write_trigger_dispatch($1,$2,$3,$4,$5)',current_schema())
                INTO STRICT handler USING trigger_name,ctx,result,on_write_ctx,stored_row;
            result := handler.result;
            write_state := handler.write_state;
            on_write_ctx.sets := handler.sets;
            IF result.failed THEN EXIT write_pipeline; END IF;
        END LOOP;

        IF document_rules IS NOT NULL AND document_mode='post' THEN
            CALL a_document_accounting_event(ctx,result,'post',document_rules,in_table_id,
                saved_ref,NOT in_is_insert,write_state,stored_row,in_params,on_write_ctx.sets);
            IF result.failed THEN EXIT write_pipeline; END IF;
        ELSIF document_rules IS NOT NULL AND document_mode='save'
              AND (cardinality(r_type.before_write)>0 OR cardinality(r_type.on_write)>0) THEN
            CALL a_write_document_sets(ctx,result,on_write_ctx);
            IF result.failed THEN EXIT write_pipeline; END IF;
        END IF;

        IF cardinality(r_type.on_write)>0 OR document_mode='post' THEN
            -- Nested saves can update the canonical row after the initial write.
            EXECUTE format('SELECT r AS typed, to_jsonb(r) AS fields FROM %I.%I r WHERE ref$=$1',
                current_schema(),r_type.type_name) INTO stored USING saved_ref;
            GET DIAGNOSTICS affected_rows = ROW_COUNT;
            IF affected_rows <> 1 THEN
                CALL a_log_error(result.msg,result.failed,'Canonical stored object could not be loaded after OnWrite');
                EXIT write_pipeline;
            END IF;
            stored_row:=stored.typed;
            stored_data_snapshot:=stored.fields;
        END IF;
        IF r_type.typ='md_exchange_plan' THEN
            exchange_fields:=stored_data_snapshot;
            CALL a_exchange_check_node(in_table_id,saved_ref,previous_fields,NULL,'stored',exchange_fields);
        ELSE
            CALL a_exchange_changed(in_table_id,jsonb_build_object('-1',saved_ref));
        END IF;
        CALL a_exchange_end_scope(in_table_id);
    END write_pipeline;

    IF result.failed THEN
        -- Raise inside this procedure's existing subtransaction. PL/pgSQL keeps
        -- result variables while rolling back only this writer's own changes.
        save_refused := true;
        RAISE EXCEPTION USING ERRCODE = 'R1001', MESSAGE = 'Object save refused';
    END IF;

    IF NOT result.failed THEN
        EXECUTE format('SELECT %I.presentation($1)::text',current_schema())
            INTO STRICT audit_presentation USING stored_row;
        PERFORM a_event_log_emit(ctx,
            CASE WHEN in_is_insert THEN '_$Data$_.New' ELSE '_$Data$_.Update' END,
            in_actual_ref, '', audit_presentation, 3::smallint, audit_presentation_before);
    END IF;
EXCEPTION
    WHEN others THEN
        -- Roll back a refused save, preserving genuine errors raised by handlers.
        IF NOT save_refused OR SQLSTATE <> 'R1001' THEN
            RAISE;
        END IF;
END;
$$ LANGUAGE plpgsql;


-- Adapters supply a single physical composite. Pending file bodies stay
-- in upload staging and each invocation retains its own set of field IDs.
CREATE PROCEDURE a_write_object_candidate(
    IN ctx a_ctx, INOUT result a_result, IN type_id text, IN inserting boolean,
    INOUT actual_ref uuid, IN candidate record, IN omit_version boolean,
    IN take_uploads boolean, IN characteristic_changes jsonb, IN params jsonb,
    IN loading boolean, IN document_command text
) LANGUAGE plpgsql AS $$
DECLARE
    version bigint;
    uploads integer[];
BEGIN
    IF result.failed THEN RETURN; END IF;
    IF NOT omit_version THEN
        EXECUTE 'SELECT ($1)."version$"::bigint' INTO STRICT version USING candidate;
    END IF;
    IF take_uploads AND to_regclass('pg_temp.a_blob_upload') IS NOT NULL THEN
        -- The primary key is field_id. Reserve just the pending uploads of
        -- this call and remember their IDs independently of nested writes.
        WITH claimed AS (
            UPDATE pg_temp.a_blob_upload SET candidate_rel='pg_temp.a_blob_upload'::regclass
             WHERE candidate_rel IS NULL RETURNING field_id
        ) SELECT array_agg(field_id) INTO uploads FROM claimed;
        IF uploads IS NOT NULL AND EXISTS(SELECT FROM unnest(uploads) u(id)
            WHERE NOT EXISTS(SELECT FROM a_type_field_map f
                WHERE f.owner_id=type_id AND f.field_id=u.id::text AND f.field_typ='a' AND f.field_type_typ='md_blob')) THEN
            RAISE EXCEPTION 'Upload targets an unknown or unsupported blob field';
        END IF;
    END IF;

    CALL a_save_object_row(ctx,result,type_id,inserting,actual_ref,version,candidate,
        characteristic_changes,params,loading,document_command,uploads);
END $$;
REVOKE ALL ON PROCEDURE a_write_object_candidate(a_ctx,a_result,text,boolean,uuid,record,boolean,boolean,jsonb,jsonb,boolean,text)
    FROM PUBLIC,r1_runtime;

DROP PROCEDURE IF EXISTS a_call_save_obj CASCADE;

CREATE PROCEDURE a_call_save_obj(
    IN ctx a_ctx,
    INOUT result a_result,
    INOUT data anyelement,
    IN in_params jsonb DEFAULT NULL,
    IN in_load_mode boolean DEFAULT false,
    IN in_document_write_mode text DEFAULT NULL
)
AS
$$
DECLARE
    r_type record;
    r_ref_field record;
    r_version_field record;
    actual_ref uuid;
    input_version bigint;
    is_insert boolean;
BEGIN
    IF result.failed THEN RETURN; END IF;
    CALL a_exchange_barrier();

    SELECT tm.id,
           tm.type_name
    INTO r_type
    FROM pg_type pt
    JOIN a_type_map tm ON tm.class_oid = pt.typrelid
    WHERE pt.oid = pg_typeof(data)::oid
      AND tm.t_typ = 't';

    IF NOT FOUND THEN
        call a_log_error(result.msg, result.failed, 'Typed object save expects a published table composite');
        RETURN;
    END IF;

    SELECT f.field_name,
           tm.type_name AS ref_type_name
    INTO r_ref_field
    FROM a_type_field_map f
    JOIN a_type_map tm ON tm.id = f.field_type_id
    WHERE f.owner_id = r_type.id
      AND f.field_name = 'ref$';

    SELECT f.field_name,
           tm.type_name AS version_type_name
    INTO r_version_field
    FROM a_type_field_map f
    JOIN a_type_map tm ON tm.id = f.field_type_id
    WHERE f.owner_id = r_type.id
      AND f.field_name = 'version$';

    IF r_ref_field.field_name IS NULL OR r_version_field.field_name IS NULL THEN
        call a_log_error(result.msg, result.failed, 'Typed object save requires ref$ and version$ fields');
        RETURN;
    END IF;

    EXECUTE format(
        'SELECT ($1).%I::uuid, ($1).%I::bigint',
        r_ref_field.field_name,
        r_version_field.field_name
    ) INTO actual_ref, input_version USING data;

    is_insert := actual_ref IS NULL OR (in_load_mode IS TRUE AND
        replace(actual_ref::text, '-', '') = repeat('0', 28) || right(r_type.id, 4));
    IF is_insert THEN
        IF input_version IS NOT NULL AND input_version <> 0 THEN
            call a_log_error(result.msg, result.failed, 'New typed object version must be null or 0');
            RETURN;
        END IF;
        actual_ref := a_uuid_v7(right(r_type.id, 4)::a_table_id_domain);
        input_version := 0;
    ELSE
        IF right(actual_ref::text, 4) <> right(r_type.id, 4) THEN
            call a_log_error(result.msg, result.failed, 'Typed object ref does not match its composite type');
            RETURN;
        END IF;
        IF (input_version IS NULL AND in_load_mode IS NOT TRUE) OR input_version < 0 THEN
            call a_log_error(result.msg, result.failed, 'Typed object update requires a non-negative version');
            RETURN;
        END IF;
    END IF;

    IF is_insert THEN
        CALL a_write_object_candidate(ctx,result,r_type.id,true,actual_ref,
            jsonb_populate_record(data,jsonb_build_object('ref$',actual_ref,'version$',0)),
            false,false,NULL,in_params,in_load_mode,in_document_write_mode);
    ELSE
        CALL a_write_object_candidate(ctx,result,r_type.id,false,actual_ref,data,
            input_version IS NULL,false,NULL,in_params,in_load_mode,in_document_write_mode);
    END IF;
    IF NOT result.failed THEN
        EXECUTE format('SELECT * FROM %I.%I WHERE ref$=$1',current_schema(),r_type.type_name)
            INTO STRICT data USING actual_ref;
    END IF;
EXCEPTION
    WHEN serialization_failure OR deadlock_detected THEN RAISE;
    WHEN others THEN
        CALL a_log_exception(result.msg, result.failed, ctx.is_debug, SQLSTATE, SQLERRM);
END;
$$ LANGUAGE plpgsql;


DROP PROCEDURE IF EXISTS a_call_json_save_obj CASCADE;

CREATE PROCEDURE a_call_json_save_obj(
    IN ctx a_ctx,
    INOUT result a_result,
    IN in_table_id text,
    IN in_data jsonb,
    INOUT out_data jsonb,
    IN in_characteristic_changes jsonb DEFAULT NULL,
    IN in_params jsonb DEFAULT NULL,
    IN in_load_mode boolean DEFAULT false,
    IN in_document_write_mode text DEFAULT NULL
)
AS
$$
DECLARE
    r_type record;
    r_ref_field record;
    r_version_field record;
    r_predefined_field record;
    r_field record;
    is_insert boolean;
    actual_ref uuid;
    ref_value jsonb;
    field_value jsonb;
    val_sqls text[] := '{}';
    value_expr text;
    sql_cmd text;
    output_expr text;
    invalid_field_count integer;
    outcome record;
BEGIN
    out_data := NULL;
    IF result.failed THEN RETURN; END IF;
    CALL a_exchange_barrier();
    IF in_data IS NULL OR jsonb_typeof(in_data) <> 'object' THEN
        call a_log_error(result.msg, result.failed, 'Object value must be a field-ID JSON object');
        RETURN;
    END IF;

    SELECT tm.id, tm.type_name
    INTO r_type
    FROM a_type_map tm
    WHERE tm.id = in_table_id
      AND tm.t_typ = 't' AND tm.typ IS DISTINCT FROM 'md_enum';
    IF NOT FOUND THEN
        call a_log_error(result.msg, result.failed, 'Object type is not a writable PostgreSQL table');
        RETURN;
    END IF;

    SELECT f.field_id, f.field_name, tm.type_name AS type_name
    INTO r_ref_field
    FROM a_type_field_map f
    JOIN a_type_map tm ON tm.id = f.field_type_id
    WHERE f.owner_id = in_table_id
      AND f.field_name = 'ref$';
    SELECT f.field_id, f.field_name, tm.type_name AS type_name
    INTO r_version_field
    FROM a_type_field_map f
    JOIN a_type_map tm ON tm.id = f.field_type_id
    WHERE f.owner_id = in_table_id
      AND f.field_name = 'version$';
    SELECT f.field_id, f.field_name
    INTO r_predefined_field
    FROM a_type_field_map f
    WHERE f.owner_id = in_table_id
      AND f.field_name = 'predefined_name$';
    IF r_ref_field.field_name IS NULL OR r_version_field.field_name IS NULL THEN
        call a_log_error(result.msg, result.failed, 'Object type requires ref$ and version$ fields');
        RETURN;
    END IF;

    ref_value := in_data -> r_ref_field.field_id;
    is_insert := ref_value IS NULL OR jsonb_typeof(ref_value) = 'null';
    IF NOT is_insert THEN
        BEGIN
            actual_ref := a_jsonb_scalar_to_text(ref_value)::uuid;
        EXCEPTION WHEN others THEN
            call a_log_error(result.msg, result.failed, 'Object ref must be a valid UUID');
            RETURN;
        END;
        IF replace(actual_ref::text, '-', '') = repeat('0', 28) || right(in_table_id, 4) THEN
            is_insert := true;
        ELSIF right(actual_ref::text, 4) <> right(in_table_id, 4) THEN
            call a_log_error(result.msg, result.failed, 'Object ref type does not match the declared object type');
            RETURN;
        END IF;
    END IF;
    IF is_insert THEN
        actual_ref := a_uuid_v7(right(in_table_id, 4)::a_table_id_domain);
    END IF;

    invalid_field_count := a_conf_ignored_json_field_count(in_table_id, NULL, in_data);
    IF r_predefined_field.field_id IS NOT NULL AND in_data ? r_predefined_field.field_id THEN
        invalid_field_count := invalid_field_count + 1;
    END IF;
    IF invalid_field_count > 0 THEN
        call a_log_error(
            result.msg,
            result.failed,
            'Object value contains unknown, malformed, or unavailable field ids'
        );
        RETURN;
    END IF;

    FOR r_field IN
        SELECT f.field_typ,
               f.field_id,
               f.field_name,
               f.field_type_id,
               tm.type_name AS field_type_name, tm.typ AS metadata_kind, f.use_for, f.owner_typ
        FROM a_type_field_map f
        JOIN a_type_map tm ON tm.id = f.field_type_id
        WHERE f.owner_id = in_table_id
        ORDER BY f.attnum
    LOOP
        IF r_field.field_name = 'predefined_name$' THEN
            value_expr := 'NULL';
        ELSIF r_field.field_name = r_ref_field.field_name THEN
            value_expr := format('%L::%I', actual_ref::text, r_ref_field.type_name);
        ELSIF r_field.use_for = (CASE WHEN coalesce((in_data->>'-7')::boolean,false) THEN 'for_item' ELSE 'for_folder' END)
              AND (in_load_mode IS NOT TRUE OR in_data ->> r_field.field_id IS NULL) THEN
            IF (in_data -> r_field.field_id) IS NOT NULL AND (in_data -> r_field.field_id) <> 'null'::jsonb AND r_field.field_id <> '-5' THEN
                call a_log_error(result.msg, result.failed, format('Field %s is unavailable for this kind of object',r_field.field_name));
                RETURN;
            END IF;
            value_expr := 'NULL';
        ELSIF r_field.metadata_kind = 'md_blob' THEN
            value_expr := format('0::%I', r_field.field_type_name);
        ELSE
            field_value := in_data -> r_field.field_id;
            IF r_field.owner_typ='md_exchange_plan' AND r_field.field_id IN ('-20','-21') THEN
                field_value:=a_exchange_node_number(in_table_id,actual_ref,field_value);
            END IF;
            value_expr := a_conf_json_value_sql(
                'field',
                r_field.field_type_id,
                r_field.field_typ,
                field_value
            );
        END IF;
        val_sqls := val_sqls || value_expr;
    END LOOP;

    sql_cmd := format('CALL %I.a_write_object_candidate($1,$2,$3,$4,$5,ROW(%s)::%I.%I,$6,true,$7,$8,$9,$10)',
        current_schema(),array_to_string(val_sqls,', '),current_schema(),r_type.type_name);
    EXECUTE sql_cmd INTO STRICT outcome USING ctx,result,in_table_id,is_insert,actual_ref,
        in_load_mode IS TRUE AND NOT is_insert AND in_data->>r_version_field.field_id IS NULL,
        in_characteristic_changes,in_params,in_load_mode,in_document_write_mode;
    result:=outcome.result;
    IF NOT result.failed THEN
        output_expr:=a_conf_full_json_expr(in_table_id,'r',false);
        IF r_predefined_field.field_id IS NOT NULL THEN
            output_expr:=format('(%s) - %L',output_expr,r_predefined_field.field_id);
        END IF;
        EXECUTE format('SELECT %s FROM %I.%I AS r WHERE r.ref$=$1',output_expr,current_schema(),r_type.type_name)
            INTO STRICT out_data USING outcome.actual_ref;
    END IF;
EXCEPTION
    WHEN serialization_failure OR deadlock_detected THEN RAISE;
    WHEN others THEN
        CALL a_log_exception(result.msg, result.failed, ctx.is_debug, SQLSTATE, SQLERRM);
END;
$$ LANGUAGE plpgsql;


DROP PROCEDURE IF EXISTS a_call_conf_save_obj CASCADE;

CREATE PROCEDURE a_call_conf_save_obj(
    IN ctx a_ctx,
    INOUT result a_result,
    IN in_json jsonb,
    INOUT out_json jsonb,
    IN in_params jsonb DEFAULT NULL,
    IN in_load_mode boolean DEFAULT false
)
AS
$$
DECLARE
    ref_token text;
    ref_suffix text;
    table_id text;
    is_insert boolean;
    actual_ref uuid;
    r_type record;
    r_ref_field record;
    r_version_field record;
    r_field record;
    expected_len integer;
    actual_len integer;
    v_index integer := 1;
    candidate_kind boolean;
    v_value jsonb;
    v_value_expr text;
    col_sqls text[] := '{}';
    val_sqls text[] := '{}';
    input_version numeric;
    outcome record;
    tuple_sql text;
    sql_cmd text;
    output_expr text;
BEGIN
    out_json := NULL;
    IF result.failed THEN RETURN; END IF;
    CALL a_exchange_barrier();
    IF in_json IS NULL OR jsonb_typeof(in_json) <> 'array' THEN
        call a_log_error(result.msg, result.failed, 'Input json must be array');
        RETURN;
    END IF;

    actual_len := jsonb_array_length(in_json);
    IF actual_len < 1 THEN
        call a_log_error(result.msg, result.failed, 'Input json array must contain ref as first item');
        RETURN;
    END IF;

    ref_token := a_jsonb_scalar_to_text(in_json -> 0);
    IF length(ref_token) = 4 THEN
        is_insert := true;
        ref_suffix := ref_token;
        IF ref_suffix !~ '^[0-9a-f]{4}$' THEN
            call a_log_error(result.msg, result.failed, 'Insert ref token must be 4 hex chars');
            RETURN;
        END IF;
        table_id := '1' || ref_suffix;
        actual_ref := a_uuid_v7(ref_suffix::a_table_id_domain);
    ELSE
        is_insert := false;
        BEGIN
            actual_ref := ref_token::uuid;
        EXCEPTION WHEN others THEN
            call a_log_error(result.msg, result.failed, 'Update ref must be valid uuid');
            RETURN;
        END;
        ref_suffix := right(actual_ref::text, 4);
        table_id := '1' || ref_suffix;
    END IF;

    SELECT tm.id,
           tm.type_name
    INTO r_type
    FROM a_type_map tm
    WHERE tm.id = table_id
      AND tm.t_typ = 't';

    IF NOT FOUND THEN
        call a_log_error(result.msg, result.failed, 'Table type not found by ref suffix. table_id=' || table_id);
        RETURN;
    END IF;

    SELECT f.field_name,
           tm.type_name AS ref_type_name
    INTO r_ref_field
    FROM a_type_field_map f
    JOIN a_type_map tm ON tm.id = f.field_type_id
    WHERE f.owner_id = table_id
      AND f.field_name = 'ref$';

    SELECT f.field_name
    INTO r_version_field
    FROM a_type_field_map f
    WHERE f.owner_id = table_id
      AND f.field_name = 'version$';

    IF r_ref_field.field_name IS NULL OR r_version_field.field_name IS NULL THEN
        call a_log_error(result.msg, result.failed, 'Object save requires ref$ and version$ fields');
        RETURN;
    END IF;

    SELECT count(*)
    INTO expected_len
    FROM a_type_field_map f
    WHERE f.owner_id = table_id
      AND f.field_name <> 'predefined_name$';

    IF actual_len <> expected_len THEN
        call a_log_error(result.msg, result.failed, 'Input length mismatch. expected=' || expected_len || ', actual=' || actual_len);
        RETURN;
    END IF;

    col_sqls := ARRAY[format('%I', r_ref_field.field_name)];
    val_sqls := ARRAY[format('%L::%I', actual_ref::text, r_ref_field.ref_type_name)];

    SELECT (in_json ->> position::integer)::boolean INTO candidate_kind FROM (
        SELECT f.field_id, row_number() OVER (ORDER BY f.field_id DESC) AS position
        FROM a_type_field_map f WHERE f.owner_id=table_id AND f.field_name NOT IN ('ref$','predefined_name$')
    ) ordered_fields WHERE field_id='-7';
    FOR r_field IN
        SELECT f.field_typ,
               f.field_id,
               f.field_name,
               f.field_type_id, f.use_for, f.owner_typ
        FROM a_type_field_map f
        WHERE f.owner_id = table_id
          AND f.field_name NOT IN ('ref$', 'predefined_name$')
        ORDER BY f.field_id DESC
    LOOP
        v_value := in_json -> v_index;
        IF r_field.owner_typ='md_exchange_plan' AND r_field.field_id IN ('-20','-21') AND v_value<>'null' THEN
            v_value:=a_exchange_node_number(table_id,actual_ref,v_value);
        END IF;
        IF r_field.use_for = (CASE WHEN candidate_kind THEN 'for_item' ELSE 'for_folder' END)
           AND (in_load_mode IS NOT TRUE OR v_value = 'null'::jsonb) THEN
            IF v_value <> 'null'::jsonb AND r_field.field_id <> '-5' THEN
                call a_log_error(result.msg, result.failed, format('Field %s is unavailable for this kind of object',r_field.field_name));
                RETURN;
            END IF;
            v_value_expr := 'NULL';
        ELSE
            v_value_expr := a_conf_json_value_sql('field', r_field.field_type_id, r_field.field_typ, v_value);
        END IF;

        IF r_field.field_name = r_version_field.field_name THEN
            BEGIN
                input_version := CASE WHEN in_load_mode AND v_value = 'null'::jsonb THEN NULL
                    ELSE a_jsonb_scalar_to_text(v_value)::numeric END;
            EXCEPTION WHEN others THEN
                call a_log_error(result.msg, result.failed, 'Version must be a JSON integer number');
                RETURN;
            END;
            IF input_version <> trunc(input_version) OR input_version < 0 THEN
                call a_log_error(result.msg, result.failed, 'Version must be a non-negative integer');
                RETURN;
            END IF;
            IF is_insert AND input_version <> 0 THEN
                call a_log_error(result.msg, result.failed, 'New object version must be 0');
                RETURN;
            END IF;
        END IF;

        col_sqls := col_sqls || format('%I', r_field.field_name);
        val_sqls := val_sqls || v_value_expr;
        v_index := v_index + 1;
    END LOOP;

    IF input_version IS NULL AND (in_load_mode IS NOT TRUE OR is_insert) THEN
        call a_log_error(result.msg, result.failed, 'Version value is missing from input');
        RETURN;
    END IF;

    -- Legacy positional input is in descending field-ID order, while a
    -- table composite follows attnum and includes the reserved name column.
    SELECT string_agg(CASE WHEN f.field_name='predefined_name$' THEN 'NULL'
               ELSE val_sqls[array_position(col_sqls,format('%I',f.field_name))] END, ', ' ORDER BY f.attnum)
      INTO tuple_sql FROM a_type_field_map f WHERE f.owner_id=table_id;
    sql_cmd:=format('CALL %I.a_write_object_candidate($1,$2,$3,$4,$5,ROW(%s)::%I.%I,$6,false,NULL,$7,$8,NULL)',
        current_schema(),tuple_sql,current_schema(),r_type.type_name);
    EXECUTE sql_cmd INTO STRICT outcome USING ctx,result,table_id,is_insert,actual_ref,
        input_version IS NULL,in_params,in_load_mode;
    result:=outcome.result;
    IF NOT result.failed THEN
        output_expr:=a_conf_full_json_expr(table_id,'r',true);
        EXECUTE format('SELECT %s FROM %I.%I AS r WHERE r.ref$=$1',output_expr,current_schema(),r_type.type_name)
            INTO STRICT out_json USING outcome.actual_ref;
    END IF;
EXCEPTION
    WHEN serialization_failure OR deadlock_detected THEN RAISE;
    WHEN others THEN
        CALL a_log_exception(result.msg, result.failed, ctx.is_debug, SQLSTATE, SQLERRM);
END;
$$ LANGUAGE plpgsql;


-- Browser entry points invoke these writers as the platform owner. The RLS read
-- role must not invoke the overloads that accept trusted load mode.
REVOKE ALL ON PROCEDURE a_save_object_row(a_ctx,a_result,text,boolean,uuid,bigint,record,jsonb,jsonb,boolean,text,integer[]),
    a_call_save_obj(a_ctx,a_result,anyelement,jsonb,boolean,text),
    a_call_json_save_obj(a_ctx,a_result,text,jsonb,jsonb,jsonb,jsonb,boolean,text),
    a_call_conf_save_obj(a_ctx,a_result,jsonb,jsonb,jsonb,boolean),
    a_delete_obj_node(a_ctx,a_result,text,uuid,bigint,boolean,uuid[],jsonb,uuid,uuid,jsonb,uuid[],regclass),
    a_call_delete_obj(a_ctx,a_result,anyelement,boolean) FROM PUBLIC,r1_runtime;

DROP FUNCTION IF EXISTS a_conf_union_json(text, jsonb) CASCADE;
DROP FUNCTION IF EXISTS a_conf_union_json(text, jsonb, text) CASCADE;

CREATE FUNCTION a_conf_union_json(
    in_type_id text,
    in_value jsonb
)
    RETURNS jsonb
AS
$$
DECLARE
    r_branch        record;
    v_branch_value  jsonb;
    v_selected_value jsonb;
    v_selected_tag  integer;
    v_selected_count integer := 0;
BEGIN
    IF in_value IS NULL OR jsonb_typeof(in_value) = 'null' THEN
        RETURN NULL;
    END IF;
    IF jsonb_typeof(in_value) <> 'object' THEN
        RAISE EXCEPTION
            'Union physical value must be jsonb object. type_id=%, value=%',
            in_type_id,
            in_value;
    END IF;

    /*
       Full-union physical branch ids and their wire tags are platform-fixed.
       a_conf_full_json_expr validates the mapped owner as md_scalar_ref_union
       before it emits this call, so row serialization needs no second access
       to the private configuration maps while application rows execute under
       the low-authority RLS role.
    */
    FOR r_branch IN
        SELECT branch.key AS field_id,
               branch.value AS field_value
        FROM jsonb_each(in_value) AS branch(key, value)
        ORDER BY branch.key
    LOOP
        IF r_branch.field_id NOT IN ('r', 'b', 'n', 's', 't') THEN
            RAISE EXCEPTION
                'Unknown physical union branch. type_id=%, field_id=%',
                in_type_id,
                r_branch.field_id;
        END IF;

        v_branch_value := r_branch.field_value;
        IF v_branch_value IS NULL OR jsonb_typeof(v_branch_value) = 'null' THEN
            CONTINUE;
        END IF;

        v_selected_count := v_selected_count + 1;
        IF v_selected_count > 1 THEN
            RAISE EXCEPTION
                'Full union has more than one populated branch. type_id=%, value=%',
                in_type_id,
                in_value;
        END IF;

        v_selected_tag := CASE r_branch.field_id
            WHEN 'r' THEN 0
            WHEN 'b' THEN 1
            WHEN 'n' THEN 2
            WHEN 's' THEN 3
            WHEN 't' THEN 4
        END;
        IF r_branch.field_id = 'b' THEN
            IF jsonb_typeof(v_branch_value) <> 'boolean' THEN
                RAISE EXCEPTION
                    'Full union boolean branch must be boolean. type_id=%, value=%',
                    in_type_id,
                    v_branch_value;
            END IF;
            v_selected_value := to_jsonb(
                CASE v_branch_value #>> '{}'
                    WHEN 'true' THEN 1
                    ELSE 0
                END
            );
        ELSIF r_branch.field_id = 't' THEN
            IF jsonb_typeof(v_branch_value) <> 'string' THEN
                RAISE EXCEPTION
                    'Full union temporal branch must be string. type_id=%, value=%',
                    in_type_id,
                    v_branch_value;
            END IF;
            -- Physical timestamp domains contain UTC components, independent of session TimeZone.
            v_selected_value := to_jsonb(to_char((v_branch_value #>> '{}')::timestamp(3), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'));
        ELSE
            v_selected_value := v_branch_value;
        END IF;
    END LOOP;

    IF v_selected_count = 0 THEN
        RETURN NULL;
    END IF;
    RETURN jsonb_build_array(v_selected_tag, v_selected_value);
END;
$$ LANGUAGE plpgsql
   IMMUTABLE;


-- Each item is one compiler-generated SQL expression. Split before formatting:
-- expressions can contain commas, and each object key must stay with its value.
CREATE OR REPLACE FUNCTION a_conf_json_projection(args text[], as_object boolean DEFAULT false)
RETURNS text LANGUAGE plpgsql IMMUTABLE STRICT AS $projection$
DECLARE
    constructor constant text := CASE WHEN as_object THEN 'jsonb_build_object' ELSE 'jsonb_build_array' END;
    width constant integer := 100; -- PostgreSQL FUNC_MAX_ARGS, even for key/value pairs
    parts text[] := '{}';
    pos integer;
BEGIN
    IF (as_object AND cardinality(args) % 2 <> 0) OR array_position(args, NULL) IS NOT NULL THEN
        RAISE EXCEPTION 'Incomplete JSON projection';
    END IF;
    IF cardinality(args) <= width THEN
        RETURN format('%s(%s)', constructor, array_to_string(args, ', '));
    END IF;
    FOR pos IN array_lower(args, 1)..array_upper(args, 1) BY width LOOP
        parts := array_append(parts, format('%s(%s)', constructor,
            array_to_string(args[pos:pos + width - 1], ', ')));
    END LOOP;
    RETURN '(' || array_to_string(parts, ' || ') || ')';
END $projection$;
REVOKE ALL ON FUNCTION a_conf_json_projection(text[],boolean) FROM PUBLIC, r1_runtime;

DROP FUNCTION IF EXISTS a_conf_full_json_expr(text, text, boolean) CASCADE;
DROP FUNCTION IF EXISTS a_conf_full_json_expr(text, text, boolean, integer) CASCADE;
DROP FUNCTION IF EXISTS a_conf_full_json_expr(text, text, boolean, integer, boolean) CASCADE;

CREATE FUNCTION a_conf_full_json_expr(
    in_owner_type_id text,
    in_row_expr text,
    in_ref_first boolean,
    in_depth integer DEFAULT 0,
    in_register_key_only boolean DEFAULT false
)
    RETURNS text
AS
$$
DECLARE
    r_owner_type record;
    r_field       record;
    r_raw_type    record;
    v_field_expr  text;
    v_child_expr  text;
    v_exprs       text[] := '{}';
    v_object_exprs text[] := '{}';
    v_field_presence_exprs text[] := '{}';
    v_expr_index   integer;
    v_array_alias text := format('u_%s', in_depth);
BEGIN
    SELECT tm.t_typ,
           tm.typ,
           tm.t_typ = 'r' AND EXISTS (
               SELECT 1 FROM a_type_map public_type
               WHERE public_type.id = '1' || right(tm.id, 4) AND public_type.t_typ = 's'
           ) AS single_field
    INTO r_owner_type
    FROM a_type_map tm
    WHERE tm.id = in_owner_type_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Full JSON owner type id not found: %', in_owner_type_id;
    END IF;
    IF r_owner_type.t_typ = 'c' AND r_owner_type.typ = 'md_scalar_ref_union' THEN
        RETURN format(
            'a_conf_union_json(%L, to_jsonb(%s))',
            in_owner_type_id,
            in_row_expr
        );
    END IF;

    FOR r_field IN
        SELECT f.owner_id,
               f.owner_name,
               f.field_typ,
               f.field_id,
               f.field_name,
               f.field_type_id,
               f.field_type_t_typ,
               f.field_type_typ,
               f.field_type_name
        FROM a_type_field_map f
        WHERE f.owner_id = in_owner_type_id
          AND (in_ref_first OR f.field_name <> 'predefined_name$')
          AND (NOT in_register_key_only OR f.field_typ='d' OR f.field_id='-13')
        ORDER BY CASE
                     WHEN in_ref_first AND f.field_name = 'ref$' THEN 0
                     ELSE 1
                     END,
                 CASE
                     WHEN in_ref_first AND f.field_name = 'ref$' THEN NULL
                     ELSE f.field_id
                     END DESC
        LOOP
            v_field_expr := format('(%s).%I', in_row_expr, r_field.field_name);

            /*
               parent_id$ is a physical helper shared by every use of a row
               composite that is targeted by attr_tree. It is not a logical
               metadata field. Emit it only for an actual child tree row;
               ordinary embedded/table values and root tree rows store NULL
               and must not expose field id -17 on the wire.
            */
            IF r_field.field_id = '-17' THEN
                IF NOT in_ref_first THEN
                    v_object_exprs := v_object_exprs || format(
                        'CASE WHEN %1$s IS NULL THEN ''{}''::jsonb ELSE jsonb_build_object(%2$L, to_jsonb(%1$s)) END',
                        v_field_expr,
                        r_field.field_id
                    );
                END IF;
                CONTINUE;
            END IF;

            IF NOT in_ref_first THEN
                v_exprs := v_exprs || format('%L', r_field.field_id);
                v_field_presence_exprs := array_append(v_field_presence_exprs,
                    format('%s IS DISTINCT FROM NULL', v_field_expr));
            END IF;

            IF r_field.field_typ = 'q' THEN
                v_exprs := v_exprs || format('a_pg_type_id_to_json((%s)::text)', v_field_expr);
                CONTINUE;
            END IF;

            /*
               Array/table-part-like field.
               Existing convention:
                   field_typ = 't' => field stored as composite_type[]
            */
            IF r_field.field_typ = 't' THEN

                IF r_field.field_type_t_typ = 'f' THEN
                    v_exprs := v_exprs || format(
                        $SQL$
                        CASE
                            WHEN %1$s IS NULL THEN NULL
                            ELSE (
                                SELECT coalesce(jsonb_agg(
                                    CASE
                                        WHEN replace((%3$s.item)::text, '-', '') = %2$L THEN NULL
                                        ELSE to_jsonb(%3$s.item)
                                    END
                                    ORDER BY %3$s.ordinality
                                ), '[]'::jsonb)
                                FROM unnest(%1$s) WITH ORDINALITY AS %3$s(item, ordinality)
                            )
                        END
                        $SQL$,
                        v_field_expr,
                        repeat('0', 28) || right(r_field.field_type_id, 4),
                        v_array_alias
                    );
                    CONTINUE;
                END IF;

                IF r_field.field_type_t_typ IN ('d', 'u') THEN
                    v_exprs := v_exprs || CASE
                        WHEN r_field.field_type_t_typ = 'd' AND r_field.field_type_name = 'sys_any_type_id'
                            THEN format('a_pg_type_id_array_to_json((%s)::text[])', v_field_expr)
                        ELSE a_conf_scalar_json_expr(r_field.field_type_id, v_field_expr, true)
                    END;
                    CONTINUE;
                END IF;

                IF r_field.field_type_t_typ = 's' THEN
                    SELECT tm.id,tm.type_name
                    INTO r_raw_type
                    FROM a_type_map tm
                    WHERE tm.id = '2' || right(r_field.field_type_id, 4)
                      AND tm.t_typ = 'r';
                    IF NOT FOUND THEN
                        RAISE EXCEPTION 'Raw composite is absent for single-field domain. type_id=%', r_field.field_type_id;
                    END IF;

                    v_child_expr := a_conf_full_json_expr(
                        r_raw_type.id,
                        format('((%s)[%s.ordinality])::%I', v_field_expr, v_array_alias, r_raw_type.type_name),
                        false,
                        in_depth + 1
                    );
                    v_exprs := v_exprs || format(
                        $SQL$
                        CASE
                            WHEN %1$s IS NULL THEN NULL
                            ELSE COALESCE(
                                (
                                    SELECT jsonb_agg(%2$s ORDER BY %3$s.ordinality)
                                    FROM generate_subscripts(%1$s, 1) AS %3$s(ordinality)
                                ),
                                '[]'::jsonb
                            )
                        END
                        $SQL$,
                        v_field_expr,
                        v_child_expr,
                        v_array_alias
                    );
                    CONTINUE;
                END IF;

                IF r_field.field_type_t_typ <> 'c' THEN
                    RAISE EXCEPTION
                        'Array output supports only domain/reference or composite element type. owner_type_id=%, field_id=%, field_type_t_typ=%',
                        in_owner_type_id,
                        r_field.field_id,
                        r_field.field_type_t_typ;
                END IF;

                v_child_expr := a_conf_full_json_expr(
                        r_field.field_type_id,
                        v_array_alias,
                        false,
                        in_depth + 1
                                );
                IF r_field.field_type_typ = 'md_scalar_ref_union' THEN
                    -- WITH ORDINALITY extends the unnest row; position is not a physical union branch.
                    v_child_expr := format('a_conf_union_json(%L, to_jsonb(%s) - %L)', r_field.field_type_id, v_array_alias, 'ordinality');
                END IF;

                v_exprs := v_exprs || format(
                        $SQL$
                CASE
                    WHEN %1$s IS NULL THEN NULL
                    ELSE COALESCE(
                        (
                            SELECT jsonb_agg(%2$s ORDER BY %3$s.ordinality)
                            FROM unnest(%1$s) WITH ORDINALITY AS %3$s
                        ),
                        '[]'::jsonb
                    )
                END
                $SQL$,
                        v_field_expr,
                        v_child_expr,
                        v_array_alias
                                      );

                /*
                   Scalar composite field.
                */
            ELSIF r_field.field_type_t_typ IN ('c', 't') THEN

                v_child_expr := a_conf_full_json_expr(
                        r_field.field_type_id,
                        v_field_expr,
                        false,
                        in_depth + 1
                                );

                v_exprs := v_exprs || format(
                        $SQL$
                CASE
                    WHEN %1$s IS NULL THEN NULL
                    ELSE %2$s
                END
                $SQL$,
                        v_field_expr,
                        v_child_expr
                                      );

                /*
                   Simple/domain scalar field.
                */
            ELSIF r_field.field_type_t_typ = 's' THEN
                SELECT tm.id,tm.type_name
                INTO r_raw_type
                FROM a_type_map tm
                WHERE tm.id = '2' || right(r_field.field_type_id, 4)
                  AND tm.t_typ = 'r';
                IF NOT FOUND THEN
                    RAISE EXCEPTION 'Raw composite is absent for single-field domain. type_id=%', r_field.field_type_id;
                END IF;

                v_child_expr := a_conf_full_json_expr(
                    r_raw_type.id,
                    format('(%s)::%I', v_field_expr, r_raw_type.type_name),
                    false,
                    in_depth + 1
                );
                v_exprs := v_exprs || format(
                    'CASE WHEN %1$s IS NULL THEN NULL ELSE %2$s END',
                    v_field_expr,
                    v_child_expr
                );
            ELSIF r_field.field_type_t_typ = 'f' THEN
                v_exprs := v_exprs || format(
                    'CASE WHEN %1$s IS NULL OR replace((%1$s)::text, ''-'', '''') = %2$L THEN NULL ELSE to_jsonb(%1$s) END',
                    v_field_expr,
                    repeat('0', 28) || right(r_field.field_type_id, 4)
                );
            ELSE
                v_exprs := v_exprs || a_conf_scalar_json_expr(r_field.field_type_id, v_field_expr);
            END IF;

        END LOOP;

    IF in_ref_first THEN
        RETURN a_conf_json_projection(v_exprs);
    END IF;

    /*
       One jsonb_build_object call per field avoids both positional identity and
       PostgreSQL's maximum-function-argument limit for wide composite types.
    */
    FOR v_expr_index IN 1..COALESCE(array_length(v_exprs, 1), 0) BY 2
    LOOP
        v_child_expr := format(
            'jsonb_build_object(%s, %s)',
            v_exprs[v_expr_index],
            v_exprs[v_expr_index + 1]
        );
        -- A single-field row exports only its physically selected alternative.
        -- Test the stored slot, not its JSON value: a selected empty value may
        -- legitimately encode as JSON null and must retain its discriminator.
        IF r_owner_type.single_field THEN
            v_child_expr := format('CASE WHEN %s THEN %s ELSE ''{}''::jsonb END',
                v_field_presence_exprs[(v_expr_index + 1) / 2], v_child_expr);
        END IF;
        v_object_exprs := array_append(v_object_exprs, v_child_expr);
    END LOOP;
    IF array_length(v_object_exprs, 1) IS NULL THEN
        RETURN '''{}''::jsonb';
    END IF;
    RETURN '(' || array_to_string(v_object_exprs, ' || ') || ')';
END;
$$ LANGUAGE plpgsql;


DROP PROCEDURE IF EXISTS a_call_conf_get_obj CASCADE;

CREATE PROCEDURE a_call_conf_get_obj(
    IN ctx a_ctx,
    INOUT result a_result,
    IN in_ref uuid,
    INOUT out_json jsonb,
    IN in_named boolean DEFAULT false
)
AS
$$
DECLARE
    ref_suffix  text;
    table_id    text;
    r_type      record;
    r_ref_field record;
    sql_expr    text;
    sql_cmd     text;
    visible_row_count integer;
    visible_rows jsonb;
BEGIN
    call a_log_debug(result.msg, ctx.is_debug, '1) initialize result');

    out_json := NULL;

    call a_log_debug(result.msg, ctx.is_debug, '2) parse table id from ref suffix');

    IF in_ref IS NULL THEN
        call a_log_error(result.msg, result.failed, 'Ref is required');
        RETURN;
    END IF;

    ref_suffix := right(in_ref::text, 4);
    table_id := '1' || ref_suffix;

    call a_log_debug(
            result.msg,
            ctx.is_debug,
            '                           ref=' || in_ref::text || ', suffix=' || ref_suffix || ', table_id=' || table_id
         );

    call a_log_debug(result.msg, ctx.is_debug, '3) load table metadata');

    SELECT tm.id,
           tm.t_typ,
           tm.typ,
           tm.type_name
    INTO r_type
    FROM a_type_map tm
    WHERE tm.id = table_id
      AND tm.t_typ = 't';

    IF NOT FOUND THEN
        call a_log_error(result.msg, result.failed, 'Table type not found by ref suffix. table_id=' || table_id);
        RETURN;
    END IF;

    table_id := r_type.id;

    IF r_type.t_typ <> 't' THEN
        call a_log_error(result.msg, result.failed, 'Ref suffix points to non-table type. type_id=' || table_id || ', t_typ=' || r_type.t_typ);
        RETURN;
    END IF;

    call a_log_debug(
            result.msg,
            ctx.is_debug,
            '                           table=' || '.' || r_type.type_name
         );

    call a_log_debug(result.msg, ctx.is_debug, '4) load ref field metadata');

    SELECT f.owner_id,
           f.field_typ,
           f.field_id,
           f.field_name,
           f.field_type_id,
           tm.type_name   AS ref_type_name
    INTO r_ref_field
    FROM a_type_field_map f
             JOIN a_type_map tm
                  ON tm.id = f.field_type_id
    WHERE f.owner_id = table_id
      AND f.field_name = 'ref$';

    IF NOT FOUND THEN
        call a_log_error(result.msg, result.failed, 'Ref field not found for table_id=' || table_id);
        RETURN;
    END IF;

    call a_log_debug(result.msg, ctx.is_debug, '5) build full json expression');

    IF in_named THEN
        -- Internal typed consumers need PostgreSQL field names for
        -- jsonb_populate_record; project only published attributes.
        SELECT '(' || string_agg(
            format('jsonb_build_object(%L, to_jsonb((r).%I))', f.field_name, f.field_name), ' || ' ORDER BY f.attnum) || ')'
          INTO sql_expr
          FROM a_type_field_map f
         WHERE f.owner_id = table_id AND f.field_name <> 'predefined_name$';
        IF sql_expr IS NULL THEN RAISE EXCEPTION 'Object field metadata is unavailable'; END IF;
    ELSE
        sql_expr := a_conf_full_json_expr(
            table_id,
            'r',
            true
                );
    END IF;

    call a_log_debug(
            result.msg,
            ctx.is_debug,
            '                           sql_expr=' || sql_expr
         );

    call a_log_debug(result.msg, ctx.is_debug, '6) build select sql');

    sql_cmd := format(
            $SQL$
        SELECT count(*)::integer,
               COALESCE(jsonb_agg(visible_row.data_value), '[]'::jsonb)
        FROM (
            SELECT %1$s AS data_value
            FROM %2$I.%3$I AS r
            WHERE (r).%4$I = $1::%5$I
        ) visible_row
        $SQL$,
            sql_expr,
            current_schema(),
            r_type.type_name,
            r_ref_field.field_name,
            r_ref_field.ref_type_name
               );

    call a_log_debug(
            result.msg,
            ctx.is_debug,
            '                           ' || sql_cmd
         );

    call a_log_debug(result.msg, ctx.is_debug, '7) execute select sql');

    SELECT executed.row_count, executed.rows
      INTO visible_row_count, visible_rows
      FROM a_execute_rls_list_query(sql_cmd, in_ref, current_schema()) executed;

    IF visible_row_count > 1 THEN
        call a_log_error(result.msg, result.failed, 'Object query returned more than one row. ref=' || in_ref::text);
        RETURN;
    END IF;

    out_json := visible_rows -> 0;

    IF out_json IS NULL THEN
        call a_log_error(result.msg, result.failed, 'Object not found. ref=' || in_ref::text);
        RETURN;
    END IF;
    call a_log_debug(result.msg, ctx.is_debug, '8) done a_call_conf_get_obj');

EXCEPTION
    WHEN others THEN
        CALL a_log_exception(result.msg, result.failed, ctx.is_debug, SQLSTATE, SQLERRM);
END;
$$ LANGUAGE plpgsql;





DROP PROCEDURE IF EXISTS a_call_get_obj(a_ctx, a_result, uuid, anyelement) CASCADE;
CREATE PROCEDURE a_call_get_obj(
    IN ctx a_ctx, INOUT result a_result, IN in_ref uuid, INOUT data anyelement
) AS
$typed_read$
DECLARE
    expected_type_id text;
    named_data jsonb;
BEGIN
    data := NULL;
    IF result.failed THEN RETURN; END IF;
    SELECT mapped.id INTO expected_type_id
      FROM pg_type physical
      JOIN pg_namespace namespace ON namespace.oid = physical.typnamespace
      JOIN a_type_map mapped ON mapped.type_name = physical.typname
     WHERE physical.oid = pg_typeof(data)::oid
       AND namespace.nspname = current_schema()
       AND mapped.t_typ = 't' AND mapped.pg_object_kind = 'table';
    IF NOT FOUND THEN RAISE EXCEPTION 'Typed object read requires a published persistent composite'; END IF;
    IF in_ref IS NOT NULL AND expected_type_id IS DISTINCT FROM a_www_persistent_type_id(in_ref) THEN
        CALL a_log_error(result.msg, result.failed, 'Object reference does not match the expected type'); RETURN;
    END IF;
    CALL a_www_require_type_site(ctx, result, expected_type_id);
    IF result.failed THEN RETURN; END IF;
    -- Share the ordinary getter's validation, metadata projection, bounded
    -- r1_runtime query and indistinguishable hidden/missing result.
    CALL a_call_conf_get_obj(ctx, result, in_ref, named_data, true);
    IF result.failed THEN RETURN; END IF;
    data := jsonb_populate_record(data, named_data);
END;
$typed_read$ LANGUAGE plpgsql;
REVOKE ALL ON PROCEDURE a_call_get_obj(a_ctx, a_result, uuid, anyelement) FROM PUBLIC;

DROP FUNCTION IF EXISTS a_conf_projection_json_parts(text, jsonb) CASCADE;
DROP FUNCTION IF EXISTS a_conf_projection_json_parts_inner(text, text, jsonb, integer, boolean) CASCADE;

CREATE FUNCTION a_conf_projection_json_parts(
    in_owner_type_id text,
    in_fields jsonb
)
    RETURNS a_query_parts
    STABLE
AS
$$
DECLARE
    v_root_table_name text;
    v_inner           a_query_parts;
BEGIN
       SELECT t.type_name
       INTO v_root_table_name
       FROM a_type_map t
       WHERE t.id = in_owner_type_id;

    IF v_root_table_name IS NULL OR v_root_table_name = '' THEN
        RAISE EXCEPTION
            'Root table name not found. owner_type_id=%',
            in_owner_type_id;
    END IF;

    v_inner := a_conf_projection_json_parts_inner(
        in_owner_type_id,
        '__t0',
        in_fields,
        1,
        false
    );

    RETURN (
        v_inner.select_expr,
        ARRAY[
            format('FROM %I AS __t0', v_root_table_name)
        ] || COALESCE(v_inner.from_parts, '{}'),
        v_inner.next_alias
    )::a_query_parts;
END;
$$ LANGUAGE plpgsql;


CREATE FUNCTION a_conf_projection_json_parts_inner(
    in_owner_type_id text,
    in_row_expr text,
    in_fields jsonb,
    in_alias_next integer,
    in_disallow_dot_paths boolean DEFAULT false
)
    RETURNS a_query_parts
    STABLE
AS
$$
DECLARE
    v_item              jsonb;
    v_item_type         text;
    v_field_path        text;
    v_child_fields      jsonb;

    v_segments          text[];
    v_segment           text;
    v_segment_count     integer;
    v_i                 integer;

    v_current_type_id   text;
    v_current_row_expr  text;
    v_current_path_key  text;

    v_field             record;
    v_raw_type          record;
    v_field_expr        text;
    v_nested_type_id    text;
    v_nested_row_expr   text;

    v_ref_type_name     text;
    v_target_table_name text;
    v_target_table_expr text;

    v_join_alias        text;
    v_join_clause       text;

    v_join_keys         text[] := '{}';
    v_join_aliases      text[] := '{}';
    v_existing_idx      integer;

    v_child_parts       a_query_parts;

    v_select_args       text := '';
    v_from_parts        text[] := '{}';
    v_alias_next        integer := in_alias_next;
BEGIN
    IF in_fields IS NULL OR jsonb_typeof(in_fields) <> 'array' THEN
        RAISE EXCEPTION
            'Projection must be jsonb array. owner_type_id=%, value=%',
            in_owner_type_id,
            in_fields;
    END IF;

    FOR v_item IN
        SELECT j.value
        FROM jsonb_array_elements(in_fields) AS j(value)
    LOOP
        v_item_type := jsonb_typeof(v_item);
        v_child_fields := NULL;

        /*
           Supported item forms:

             "field"
             "ref_field.field"
             "ref_field.ref_field.field"
             ["embedded_or_table_field", ["field1", "field2"]]

           Important:
           - ids are expected to be JSON strings only.
           - numeric JSON scalar ids are intentionally not supported anymore.
        */
        IF v_item_type = 'array' THEN
            IF jsonb_array_length(v_item) <> 2 THEN
                RAISE EXCEPTION
                    'Nested projection item must be [field_id, child_fields]. owner_type_id=%, item=%',
                    in_owner_type_id,
                    v_item;
            END IF;

            IF jsonb_typeof(v_item -> 0) <> 'string' THEN
                RAISE EXCEPTION
                    'Nested projection field id must be text. owner_type_id=%, item=%',
                    in_owner_type_id,
                    v_item;
            END IF;

            v_field_path := v_item ->> 0;
            v_child_fields := v_item -> 1;

            IF v_child_fields IS NULL OR jsonb_typeof(v_child_fields) <> 'array' THEN
                RAISE EXCEPTION
                    'Child projection must be jsonb array. owner_type_id=%, field_id=%, item=%',
                    in_owner_type_id,
                    v_field_path,
                    v_item;
            END IF;

            IF position('.' IN v_field_path) > 0 THEN
                RAISE EXCEPTION
                    'Nested projection owner field cannot be dot-path. owner_type_id=%, field_path=%',
                    in_owner_type_id,
                    v_field_path;
            END IF;

        ELSIF v_item_type = 'string' THEN
            v_field_path := v_item #>> '{}';

        ELSE
            RAISE EXCEPTION
                'Projection item must be text field_id/path or [field_id, child_fields]. owner_type_id=%, item=%',
                in_owner_type_id,
                v_item;
        END IF;

        IF v_field_path IS NULL OR v_field_path = '' THEN
            RAISE EXCEPTION
                'Projection field path cannot be empty. owner_type_id=%, item=%',
                in_owner_type_id,
                v_item;
        END IF;

        IF v_field_path LIKE '.%' OR v_field_path LIKE '%.' OR v_field_path LIKE '%..%' THEN
            RAISE EXCEPTION
                'Invalid projection field path. owner_type_id=%, field_path=%',
                in_owner_type_id,
                v_field_path;
        END IF;

        IF position('.' IN v_field_path) > 0 AND in_disallow_dot_paths THEN
            RAISE EXCEPTION
                'Dot-path projection is not allowed in array nested projection. owner_type_id=%, field_path=%',
                in_owner_type_id,
                v_field_path;
        END IF;

        /*
           Nested projection semantics:
           - embedded composite
           - array/table-part composite

           Dot-path is not allowed as owner of nested projection.
        */
        IF v_child_fields IS NOT NULL THEN

            SELECT f.owner_id,
                   f.owner_name,
                   f.field_typ,
                   f.field_id,
                   f.field_name,
                   f.field_type_id,
                   f.field_type_t_typ,
                   f.field_type_typ,
                   f.field_type_name
            INTO v_field
            FROM a_type_field_map f
            WHERE f.owner_id = in_owner_type_id
              AND f.field_id = v_field_path;

            IF NOT FOUND THEN
                RAISE EXCEPTION
                    'Field id % not found for owner type id %',
                    v_field_path,
                    in_owner_type_id;
            END IF;

            v_field_expr := format('(%s).%I', in_row_expr, v_field.field_name);
            v_nested_type_id := v_field.field_type_id;

            IF v_field.field_typ = 't' THEN

                IF v_field.field_type_t_typ NOT IN ('c', 's') THEN
                    RAISE EXCEPTION
                        'Nested projection is supported only for array of composite types. field_id=%, owner_type_id=%, field_type_t_typ=%',
                        v_field_path,
                        in_owner_type_id,
                        v_field.field_type_t_typ;
                END IF;

                v_nested_row_expr := '__u.__row';
                IF v_field.field_type_t_typ = 's' THEN
                    SELECT tm.id,tm.type_name
                    INTO v_raw_type
                    FROM a_type_map tm
                    WHERE tm.id = '2' || right(v_field.field_type_id, 4)
                      AND tm.t_typ = 'r';
                    IF NOT FOUND THEN
                        RAISE EXCEPTION 'Raw composite is absent for single-field domain. type_id=%', v_field.field_type_id;
                    END IF;
                    v_nested_type_id := v_raw_type.id;
                    v_nested_row_expr := format('(__u.__row)::%I', v_raw_type.type_name);
                END IF;

                /*
                   Current restriction:
                   inside array/table-part projection dot-path is forbidden.
                */
                v_child_parts := a_conf_projection_json_parts_inner(
                    v_nested_type_id,
                    v_nested_row_expr,
                    v_child_fields,
                    1,
                    true
                );

                v_select_args :=
                    v_select_args ||
                    CASE WHEN v_select_args = '' THEN '' ELSE ', ' END ||
                    format(
                        $SQL$
                        CASE
                            WHEN %1$s IS NULL THEN NULL
                            ELSE COALESCE(
                                (
                                    SELECT jsonb_agg(%2$s ORDER BY __u.ordinality)
                                    FROM unnest(%1$s) WITH ORDINALITY AS __u(__row, ordinality)
                                    %3$s
                                ),
                                '[]'::jsonb
                            )
                        END
                        $SQL$,
                        v_field_expr,
                        v_child_parts.select_expr,
                        array_to_string(COALESCE(v_child_parts.from_parts, '{}'), E'\n')
                    );

            ELSE

                IF v_field.field_type_t_typ NOT IN ('c', 's') THEN
                    RAISE EXCEPTION
                        'Nested projection is supported only for composite fields. field_id=%, owner_type_id=%, field_type_t_typ=%',
                        v_field_path,
                        in_owner_type_id,
                        v_field.field_type_t_typ;
                END IF;

                v_nested_row_expr := v_field_expr;
                IF v_field.field_type_t_typ = 's' THEN
                    SELECT tm.id,tm.type_name
                    INTO v_raw_type
                    FROM a_type_map tm
                    WHERE tm.id = '2' || right(v_field.field_type_id, 4)
                      AND tm.t_typ = 'r';
                    IF NOT FOUND THEN
                        RAISE EXCEPTION 'Raw composite is absent for single-field domain. type_id=%', v_field.field_type_id;
                    END IF;
                    v_nested_type_id := v_raw_type.id;
                    v_nested_row_expr := format('(%s)::%I', v_field_expr, v_raw_type.type_name);
                END IF;

                v_child_parts := a_conf_projection_json_parts_inner(
                    v_nested_type_id,
                    v_nested_row_expr,
                    v_child_fields,
                    v_alias_next,
                    in_disallow_dot_paths
                );

                v_alias_next := v_child_parts.next_alias;
                v_from_parts := v_from_parts || COALESCE(v_child_parts.from_parts, '{}');

                v_select_args :=
                    v_select_args ||
                    CASE WHEN v_select_args = '' THEN '' ELSE ', ' END ||
                    format(
                        $SQL$
                        CASE
                            WHEN %1$s IS NULL THEN NULL
                            ELSE %2$s
                        END
                        $SQL$,
                        v_field_expr,
                        v_child_parts.select_expr
                    );

            END IF;

            CONTINUE;
        END IF;

        /*
           Scalar or dot-path projection.

           Examples:
             "desc"
             "parent.desc"
             "parent.owner.desc"
        */
        v_segments := string_to_array(v_field_path, '.');
        v_segment_count := array_length(v_segments, 1);

        v_current_type_id := in_owner_type_id;
        v_current_row_expr := in_row_expr;
        v_current_path_key := '';

        FOR v_i IN 1..v_segment_count LOOP
            v_segment := v_segments[v_i];

            SELECT f.owner_id,
                   f.owner_name,
                   f.field_typ,
                   f.field_id,
                   f.field_name,
                   f.field_type_id,
                   f.field_type_t_typ,
                   f.field_type_typ,
                   f.field_type_name
            INTO v_field
            FROM a_type_field_map f
            WHERE f.owner_id = v_current_type_id
              AND f.field_id = v_segment;

            IF NOT FOUND THEN
                RAISE EXCEPTION
                    'Field segment % not found. owner_type_id=%, full_path=%',
                    v_segment,
                    v_current_type_id,
                    v_field_path;
            END IF;

            v_field_expr := format('(%s).%I', v_current_row_expr, v_field.field_name);

            /*
               Every middle segment of dot-path must be a simple reference.
               Reference target tables always have ref as PK.
            */
            IF v_i < v_segment_count THEN

                IF v_field.field_type_typ NOT IN ('md_site', 'md_catalog', 'md_document', 'md_enum', 'md_characteristic_type_plan', 'md_chart_of_accounts', 'md_exchange_plan') THEN
                    RAISE EXCEPTION
                        'Dot-path segment must be reference field. owner_type_id=%, field_id=%, field_type_typ=%, full_path=%',
                        v_current_type_id,
                        v_segment,
                        v_field.field_type_typ,
                        v_field_path;
                END IF;

                v_current_path_key :=
                    CASE
                        WHEN v_current_path_key = '' THEN v_segment
                        ELSE v_current_path_key || '.' || v_segment
                    END;

                v_existing_idx := NULL;

                SELECT s.i
                INTO v_existing_idx
                FROM generate_subscripts(v_join_keys, 1) AS s(i)
                WHERE v_join_keys[s.i] = v_current_path_key
                LIMIT 1;

                IF v_existing_idx IS NOT NULL THEN
                    v_current_row_expr := v_join_aliases[v_existing_idx];
                    SELECT tm.id
                    INTO v_current_type_id
                    FROM a_type_map tm
                    WHERE tm.t_typ = 't'
                      AND tm.type_name = left(v_field.field_type_name, length(v_field.field_type_name) - 5);
                    IF NOT FOUND THEN
                        RAISE EXCEPTION 'Reference target table is absent from type map. field_type_name=%',
                            v_field.field_type_name;
                    END IF;
                ELSE
                    v_ref_type_name := v_field.field_type_name;

                    IF v_ref_type_name IS NULL
                       OR length(v_ref_type_name) <= 5
                       OR right(v_ref_type_name, 5) <> '$_ref'
                    THEN
                        RAISE EXCEPTION
                            'Reference field_type_name must end with $_ref. owner_type_id=%, field_id=%, field_type_name=%',
                            v_current_type_id,
                            v_segment,
                            v_ref_type_name;
                    END IF;

                    /*
                       Example:
                         catalog2$_ref -> catalog2
                         doc$_ref      -> doc
                    */
                    v_target_table_name := left(v_ref_type_name, length(v_ref_type_name) - 5);
                    v_target_table_expr := format('%I', v_target_table_name);

                    v_join_alias := format('__t%s', v_alias_next);
                    v_alias_next := v_alias_next + 1;

                    v_join_clause := format(
                        'LEFT JOIN %s AS %I ON %I.%I = %s',
                        v_target_table_expr,
                        v_join_alias,
                        v_join_alias,
                        'ref$',
                        v_field_expr
                    );

                    v_from_parts := v_from_parts || v_join_clause;
                    v_join_keys := v_join_keys || v_current_path_key;
                    v_join_aliases := v_join_aliases || v_join_alias;

                    v_current_row_expr := v_join_alias;
                    SELECT tm.id
                    INTO v_current_type_id
                    FROM a_type_map tm
                    WHERE tm.t_typ = 't'
                      AND tm.type_name = v_target_table_name;
                    IF NOT FOUND THEN
                        RAISE EXCEPTION 'Reference target table is absent from type map. target_table=%',
                            v_target_table_name;
                    END IF;
                END IF;

            ELSE

                /*
                   Leaf segment.
                   Embedded composite / array-composite leaf still requires nested projection.
                */
                IF v_field.field_typ = 't' AND v_field.field_type_t_typ IN ('c', 's') THEN
                    RAISE EXCEPTION
                        'Array composite field % requires nested projection. owner_type_id=%, full_path=%',
                        v_segment,
                        v_current_type_id,
                        v_field_path;
                END IF;

                IF v_field.field_typ <> 't' AND v_field.field_type_t_typ IN ('c', 's') THEN
                    RAISE EXCEPTION
                        'Composite field % requires nested projection. owner_type_id=%, full_path=%',
                        v_segment,
                        v_current_type_id,
                        v_field_path;
                END IF;

                v_select_args :=
                    v_select_args ||
                    CASE WHEN v_select_args = '' THEN '' ELSE ', ' END ||
                    CASE
                        WHEN v_field.field_typ = 'q' THEN format('a_pg_type_id_to_json((%s)::text)', v_field_expr)
                        WHEN v_field.field_typ = 't' AND v_field.field_type_t_typ = 'd' AND
                             v_field.field_type_name = 'sys_any_type_id'
                            THEN format('a_pg_type_id_array_to_json((%s)::text[])', v_field_expr)
                        ELSE a_conf_scalar_json_expr(v_field.field_type_id, v_field_expr, v_field.field_typ = 't')
                    END;

            END IF;

        END LOOP;

    END LOOP;

    RETURN (
        format('jsonb_build_array(%s)', v_select_args),
        v_from_parts,
        v_alias_next
    )::a_query_parts;
END;
$$ LANGUAGE plpgsql;
