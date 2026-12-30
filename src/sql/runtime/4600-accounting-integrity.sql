-- Accounting object edits and register sets share the platform's transaction
-- lock graph. Writers of unrelated sets take compatible locks and update
-- independent snapshot witnesses. A metadata writer pins every affected
-- register, regardless of exchange membership or visibility to the caller.
CREATE OR REPLACE PROCEDURE a_accounting_lock_dependencies(in_type_id text, in_set boolean)
LANGUAGE plpgsql AS $$
DECLARE
    keys bigint[];
    observed pg_snapshot;
BEGIN
    IF in_set THEN
        keys := ARRAY[a_tx_key(39, 'accounting-dependencies', to_jsonb(in_type_id))];
        observed := pg_current_snapshot();
        PERFORM a_tx_locks('{}', keys);
        PERFORM a_tx_check(keys);
        -- In READ COMMITTED a writer waiting behind a metadata deletion
        -- must restart with the new definitions, including for a trusted load.
        IF EXISTS (SELECT FROM a_change_witness
                     WHERE resource=keys[1] AND seat=-1 AND writer<>pg_current_xact_id()
                       AND NOT pg_visible_in_snapshot(writer,observed)) THEN
            RAISE EXCEPTION 'Accounting metadata changed concurrently' USING ERRCODE='40001';
        END IF;
        PERFORM a_tx_mark(keys,true);
    ELSE
        SELECT array_agg(a_tx_key(39, 'accounting-dependencies', to_jsonb(type_id))) INTO keys
          FROM a_accounting_register_binding
         WHERE coa_type_id=in_type_id OR plan_type_id=in_type_id;
        IF keys IS NULL THEN RETURN; END IF;
        PERFORM a_tx_locks(keys);
        PERFORM a_tx_check(keys,true);
        PERFORM a_tx_mark(keys);
    END IF;
END;
$$;
REVOKE ALL ON PROCEDURE a_accounting_lock_dependencies(text,boolean) FROM PUBLIC,r1_runtime;

-- Every pending row belongs to this transaction. Successful validation
-- consumes the rows. A failed validation rolls back the entire transaction.
CREATE TABLE IF NOT EXISTS a_accounting_pending_removal (
    xid xid8 NOT NULL,
    object_id text NOT NULL,
    object_ref uuid NOT NULL,
    refresh_ids text[] NOT NULL,
    PRIMARY KEY (xid, object_id, object_ref)
);
REVOKE ALL ON TABLE a_accounting_pending_removal FROM PUBLIC,r1_runtime;

CREATE OR REPLACE FUNCTION a_accounting_references(
    reg a_accounting_register_binding, object_id text, refs uuid[]
) RETURNS boolean LANGUAGE plpgsql AS $$
DECLARE
    predicate text;
    accounts text;
    hit boolean;
BEGIN
    IF coalesce(cardinality(refs),0)=0 THEN RETURN false; END IF;
    accounts := CASE WHEN reg.correspondence
        THEN 'r."account_dr$"=ANY($1) OR r."account_cr$"=ANY($1)' ELSE 'r."account$"=ANY($1)' END;
    IF reg.coa_type_id=object_id THEN
        predicate := accounts;
    ELSIF reg.plan_type_id=object_id AND reg.max_ext_dimension_count>0 THEN
        EXECUTE format('SELECT EXISTS (SELECT FROM %s WHERE "kind$"=ANY($1))',a_accounting_key_relation(reg))
            INTO hit USING refs;
        IF hit THEN RETURN true; END IF;
        -- Never inner join through the deleted characteristic. Its identity
        -- is stored on movements even if the value is empty or Undefined.
        SELECT string_agg(format('r.%I=ANY($1)',s->>'kind_col'),' OR ') INTO STRICT predicate
          FROM jsonb_array_elements(reg.ext_slots_dr||reg.ext_slots_cr||reg.ext_slots_single) s;
        IF predicate IS NULL THEN RAISE EXCEPTION 'Incomplete accounting slot metadata'; END IF;
        predicate := predicate || ' OR EXISTS (SELECT FROM a_accounting_account_ext_dim e '
            'WHERE e.coa_type_id=$2 AND e.kind_ref=ANY($1) AND (' ||
            CASE WHEN reg.correspondence THEN 'e.account_ref=r."account_dr$" OR e.account_ref=r."account_cr$"'
                 ELSE 'e.account_ref=r."account$"' END || '))';
    ELSE
        RETURN false;
    END IF;
    EXECUTE format('SELECT EXISTS (SELECT FROM %I.%I r WHERE %s)',current_schema(),reg.table_name,predicate)
       INTO hit USING refs,reg.coa_type_id;
    RETURN hit;
END;
$$;
REVOKE ALL ON FUNCTION a_accounting_references(a_accounting_register_binding,text,uuid[]) FROM PUBLIC,r1_runtime;

CREATE OR REPLACE PROCEDURE a_accounting_removed(in_type_id text,in_ref uuid)
LANGUAGE plpgsql AS $$
DECLARE
    refresh text[];
BEGIN
    IF NOT EXISTS (SELECT FROM a_accounting_register_binding
                    WHERE coa_type_id=in_type_id OR plan_type_id=in_type_id) THEN RETURN; END IF;
    -- If the chart row disappears before its set is replaced, the old
    -- cached flags are no longer available to subtract its contribution.
    SELECT ARRAY(SELECT reg.type_id FROM a_accounting_register_binding reg
                  WHERE reg.coa_type_id=in_type_id
                    AND a_accounting_references(reg,in_type_id,ARRAY[in_ref])) INTO refresh;
    INSERT INTO a_accounting_pending_removal AS p VALUES(pg_current_xact_id(),in_type_id,in_ref,refresh)
    ON CONFLICT (xid,object_id,object_ref) DO UPDATE SET refresh_ids=p.refresh_ids||excluded.refresh_ids;
END;
$$;
REVOKE ALL ON PROCEDURE a_accounting_removed(text,uuid) FROM PUBLIC,r1_runtime;

-- A characteristic can be edited without writing an account. Check the
-- final definition against surviving primary values, including inactive rows.
CREATE OR REPLACE PROCEDURE a_accounting_check_kind_values(
    reg a_accounting_register_binding, refs uuid[]
) LANGUAGE plpgsql AS $$
DECLARE
    slots jsonb := reg.ext_slots_dr || reg.ext_slots_cr || reg.ext_slots_single;
    conflict boolean;
BEGIN
    IF jsonb_array_length(slots)=0 THEN RETURN; END IF;
    EXECUTE format(
        'SELECT EXISTS (SELECT FROM (SELECT v.kind,v.val FROM %I.%I r '
        'CROSS JOIN LATERAL (VALUES %s) v(kind,val) '
        'UNION ALL SELECT "kind$","val$" FROM %s) v '
        'LEFT JOIN %I.%I p ON p."ref$"=v.kind '
        'LEFT JOIN a_type_map t ON t.id=p."type$"::text '
        'WHERE v.kind=ANY($1) AND (t.id IS NULL OR NOT a_accounting_val_type_matches('
        'to_jsonb(v.val),t.typ,t.t_typ,t.id,t.reference_type_ids)))',
        current_schema(),reg.table_name,a_accounting_slot_values(slots),
        a_accounting_key_relation(reg),current_schema(),reg.plan_table)
      INTO conflict USING refs;
    IF conflict THEN
        RAISE EXCEPTION 'Accounting movement has an incompatible extra dimension value' USING ERRCODE='23514';
    END IF;
END;
$$;
REVOKE ALL ON PROCEDURE a_accounting_check_kind_values(a_accounting_register_binding,uuid[]) FROM PUBLIC,r1_runtime;

CREATE OR REPLACE PROCEDURE a_accounting_finish_removals()
LANGUAGE plpgsql AS $$
DECLARE
    current_xid xid8 := pg_current_xact_id_if_assigned();
    obj record;
    removed uuid[];
    reg a_accounting_register_binding;
    refresh_id text;
BEGIN
    FOR obj IN
        SELECT p.object_id,m.type_name,array_agg(p.object_ref) AS refs
          FROM a_accounting_pending_removal p JOIN a_type_map m ON m.id=p.object_id
         WHERE p.xid=current_xid GROUP BY p.object_id,m.type_name ORDER BY p.object_id
    LOOP
        EXECUTE format('SELECT array_agg(u.ref) FROM unnest($1) u(ref) '
            'WHERE NOT EXISTS (SELECT FROM %I.%I r WHERE r."ref$"=u.ref)',current_schema(),obj.type_name)
            INTO removed USING obj.refs;
        FOR reg IN SELECT * FROM a_accounting_register_binding
                    WHERE coa_type_id=obj.object_id OR plan_type_id=obj.object_id ORDER BY type_id
        LOOP
            IF a_accounting_references(reg,obj.object_id,removed) THEN
                RAISE EXCEPTION 'Accounting movements still reference %',
                    CASE WHEN reg.coa_type_id=obj.object_id THEN 'the account' ELSE 'the extra dimension type' END
                    USING ERRCODE='23503';
            END IF;
            IF reg.plan_type_id=obj.object_id THEN
                CALL a_accounting_check_kind_values(reg,obj.refs);
            END IF;
        END LOOP;
    END LOOP;
    FOR refresh_id IN SELECT DISTINCT unnest(refresh_ids) AS id
        FROM a_accounting_pending_removal WHERE xid=current_xid ORDER BY id
    LOOP
        CALL a_accounting_refresh_periods(refresh_id,NULL,NULL,'metadata');
    END LOOP;
    DELETE FROM a_accounting_pending_removal WHERE xid=current_xid;
END;
$$;
REVOKE ALL ON PROCEDURE a_accounting_finish_removals() FROM PUBLIC,r1_runtime;

-- A deferred trigger also covers trusted SQL callers outside an exchange
-- session. Pin the owning schema independently of the search path at COMMIT.
CREATE OR REPLACE FUNCTION a_accounting_removal_constraint() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER AS $$
BEGIN
    IF TG_TABLE_SCHEMA<>current_schema() OR TG_TABLE_NAME<>'a_accounting_pending_removal'
       OR NEW.xid<>pg_current_xact_id() THEN RAISE EXCEPTION 'Invalid accounting change context'; END IF;
    IF EXISTS (SELECT FROM a_accounting_pending_removal WHERE xid=NEW.xid) THEN
        CALL a_accounting_finish_removals();
    END IF;
    RETURN NULL;
END;
$$;
DO $path$ BEGIN
    EXECUTE format('ALTER FUNCTION %1$I.a_accounting_removal_constraint() SET search_path = %1$I, pg_catalog, pg_temp',
                   current_schema());
END $path$;
REVOKE ALL ON FUNCTION a_accounting_removal_constraint() FROM PUBLIC,r1_runtime;
DROP TRIGGER IF EXISTS a_accounting_removal_check ON a_accounting_pending_removal;
CREATE CONSTRAINT TRIGGER a_accounting_removal_check AFTER INSERT ON a_accounting_pending_removal
    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION a_accounting_removal_constraint();
