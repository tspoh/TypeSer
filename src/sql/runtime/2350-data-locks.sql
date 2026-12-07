-- All writers and explicit data locks use the same typed keys and ordering.
DROP FUNCTION IF EXISTS a_data_lock_pairs(text,jsonb,text[],boolean,boolean,boolean,boolean);
CREATE OR REPLACE FUNCTION a_data_lock_pairs(in_type_id text, in_rows jsonb, selected text[],
    full_key boolean, wide boolean, exclusive_mode boolean, monthly boolean DEFAULT false)
RETURNS TABLE(ns integer, k integer, ex boolean, partial_reader boolean, full_writer boolean) LANGUAGE plpgsql STABLE AS $pairs$
DECLARE
    t record;
    f record;
    other record;
    axis_ns integer;
    first_axis boolean;
    fields text[] := '{}';
    columns_sql text[] := '{}';
    month_fields text[] := '{}';
    prefix text := current_schema() || ':';
    pairs text[];
BEGIN
    SELECT * INTO STRICT t FROM a_type_map WHERE id=in_type_id AND t_typ='t';
    pairs := ARRAY[format('(%s,0,%L::boolean,false,false)',hashtext(prefix || 'space:' || in_type_id),wide AND exclusive_mode)];
    IF wide THEN
        RETURN QUERY SELECT hashtext(prefix || 'space:' || in_type_id),0,exclusive_mode,false,false;
        RETURN;
    END IF;
    FOR f IN SELECT m.*,format_type(a.atttypid,a.atttypmod) AS sql_type
        FROM a_type_field_map m JOIN pg_attribute a ON a.attrelid=t.class_oid AND a.attnum=m.attnum
        WHERE m.owner_id=in_type_id AND (m.field_name=ANY(selected) OR monthly AND m.field_id='-13') ORDER BY m.attnum LOOP
        columns_sql := array_append(columns_sql,format('%I %s',f.field_name,f.sql_type));
        IF monthly AND f.field_id='-13' THEN month_fields := array_append(month_fields,format('date_trunc(''month'',r.%I)',f.field_name)); END IF;
        IF NOT f.field_name=ANY(selected) THEN CONTINUE; END IF;
        IF f.field_id='-1' THEN
            pairs := array_append(pairs,format('(%s,hashtext(r.%I::text),%L::boolean,false,false)',hashtext(prefix || 'object:' || in_type_id),f.field_name,exclusive_mode));
        ELSE
            fields := array_append(fields,format('r.%I',f.field_name));
            month_fields := array_append(month_fields,format('r.%I',f.field_name));
            pairs := array_append(pairs,format('(%s,pg_catalog.hash_record(ROW(r.%I)),%L::boolean,%L::boolean,%L::boolean)',
                hashtext(prefix || 'dimension:' || in_type_id || ':' || f.field_id),f.field_name,NOT full_key AND exclusive_mode,
                NOT full_key AND NOT exclusive_mode,full_key AND exclusive_mode));
            IF NOT full_key THEN
                -- Single predicates on different dimensions intersect for every value.
                -- Each direction distinguishes its own exclusive requests from all
                -- requests on the other axis; shared/shared stays compatible.
                FOR other IN SELECT field_id,attnum FROM a_type_field_map WHERE owner_id=in_type_id
                    AND field_typ='d' AND field_id<>f.field_id LOOP
                    first_axis := f.attnum<other.attnum;
                    axis_ns := hashtext(prefix || 'partial:' || in_type_id || ':' ||
                        least(f.attnum,other.attnum) || ':' || greatest(f.attnum,other.attnum));
                    pairs := array_append(pairs,format('(%s,0,false,%L::boolean,%L::boolean)',
                        axis_ns,first_axis AND exclusive_mode,NOT first_axis));
                    pairs := array_append(pairs,format('(%s,1,false,%L::boolean,%L::boolean)',
                        axis_ns,first_axis,NOT first_axis AND exclusive_mode));
                END LOOP;
            END IF;
        END IF;
    END LOOP;
    IF full_key AND NOT 'ref$'=ANY(selected) THEN
        pairs := array_append(pairs,format('(%s,pg_catalog.hash_record(ROW(%s)),%L::boolean,false,false)',
            hashtext(prefix || 'dimensions:' || in_type_id),coalesce(nullif(array_to_string(fields,', '),''),'true'),exclusive_mode));
        IF monthly THEN
            pairs := array_append(pairs,format('(%s,pg_catalog.hash_record(ROW(%s)),%L::boolean,false,false)',
                hashtext(prefix || 'dimensions:' || in_type_id),array_to_string(month_fields,', '),exclusive_mode));
        END IF;
    END IF;
    RETURN QUERY EXECUTE format('SELECT p.* FROM jsonb_to_recordset($1) AS r(%s)
        CROSS JOIN LATERAL (VALUES %s) AS p(ns,k,ex,partial_reader,full_writer)',
        coalesce(nullif(array_to_string(columns_sql,', '),''),'unused text'),array_to_string(pairs,', ')) USING in_rows;
END $pairs$;

-- Readers of a single dimension and writers of different full keys are each compatible
-- with their peers, but conflict across the two groups. Use transaction-scoped shared
-- markers for each group. The short session mutex only protects admission and is
-- released before waiting, including when a transaction revisits a key during posting.
CREATE OR REPLACE PROCEDURE a_take_data_lock_pair(ns integer,k integer,ex boolean,partial_reader boolean,full_writer boolean)
LANGUAGE plpgsql AS $intent$
DECLARE gate bigint; marker bigint; waiting bigint; held_marker bigint; held_gate bigint;
BEGIN
    IF ex THEN PERFORM pg_advisory_xact_lock(ns,k); ELSE PERFORM pg_advisory_xact_lock_shared(ns,k); END IF;
    IF NOT partial_reader AND NOT full_writer THEN RETURN; END IF;
    gate := hashtextextended(ns::text || ':' || k::text,0) & (-4)::bigint;
    LOOP
        held_gate := gate;
        PERFORM pg_advisory_lock(gate);
        waiting := NULL;
        FOR marker IN SELECT gate+offset_ FROM (VALUES (1,full_writer),(2,partial_reader)) m(offset_,needed) WHERE needed LOOP
            held_marker := marker;
            IF NOT pg_try_advisory_lock(marker) THEN held_marker := NULL; waiting := marker; EXIT; END IF;
            PERFORM pg_advisory_unlock(marker);
            held_marker := NULL;
        END LOOP;
        IF waiting IS NULL THEN
            IF partial_reader THEN PERFORM pg_advisory_xact_lock_shared(gate+1); END IF;
            IF full_writer THEN PERFORM pg_advisory_xact_lock_shared(gate+2); END IF;
        END IF;
        PERFORM pg_advisory_unlock(gate);
        held_gate := NULL;
        IF waiting IS NULL THEN RETURN; END IF;
        -- A savepoint releases the transient waiter even if the caller is cancelled
        -- just after PostgreSQL grants the lock. The shared transaction markers persist.
        BEGIN
            PERFORM pg_advisory_xact_lock(waiting);
            RAISE SQLSTATE 'ZDL01';
        EXCEPTION WHEN SQLSTATE 'ZDL01' THEN NULL;
        END;
    END LOOP;
EXCEPTION WHEN query_canceled OR OTHERS THEN
    IF held_marker IS NOT NULL THEN PERFORM pg_advisory_unlock(held_marker); END IF;
    IF held_gate IS NOT NULL THEN PERFORM pg_advisory_unlock(held_gate); END IF;
    RAISE;
END $intent$;
REVOKE ALL ON PROCEDURE a_take_data_lock_pair(integer,integer,boolean,boolean,boolean) FROM PUBLIC,r1_runtime;

CREATE OR REPLACE PROCEDURE a_lock_written_dimensions(in_type_id text, in_keys jsonb)
LANGUAGE plpgsql AS $writer$
DECLARE dims text[]; monthly boolean; pair record;
BEGIN
    IF in_keys IS NULL OR in_keys='[]'::jsonb THEN RETURN; END IF;
    SELECT coalesce(array_agg(field_name::text ORDER BY attnum),'{}') INTO dims
        FROM a_type_field_map WHERE owner_id=in_type_id AND field_typ='d';
    SELECT typ='md_turnover_register' INTO STRICT monthly FROM a_type_map WHERE id=in_type_id;
    FOR pair IN SELECT ns,k,bool_or(ex) AS exclusive_mode,bool_or(partial_reader) AS pr,bool_or(full_writer) AS fw
        FROM a_data_lock_pairs(in_type_id,in_keys,dims,true,false,true,monthly)
        GROUP BY ns,k ORDER BY ns,k LOOP
        CALL a_take_data_lock_pair(pair.ns,pair.k,pair.exclusive_mode,pair.pr,pair.fw);
    END LOOP;
END $writer$;

CREATE OR REPLACE PROCEDURE a_call_data_lock(IN ctx a_ctx, INOUT result a_result, IN in_items jsonb,
    IN in_timeout_ms integer DEFAULT NULL)
LANGUAGE plpgsql AS $locks$
DECLARE
    item jsonb; row_value jsonb; entry record; f record; t record; lock_spec record; bound jsonb;
    expressions text[]; names text[]; typed_row jsonb; ranged boolean; is_object boolean;
    full_key boolean; wide boolean; exclusive_mode boolean; dim_count integer;
    table_requests jsonb := '[]'; key_requests jsonb := '[]'; keys jsonb;
    old_timeout text := current_setting('lock_timeout');
BEGIN
    IF result.failed THEN RETURN; END IF;
    IF jsonb_typeof(in_items) IS DISTINCT FROM 'array' OR in_timeout_ms NOT BETWEEN 1 AND 600000 THEN
        RAISE EXCEPTION 'Invalid data lock items or timeout';
    END IF;
    FOR item IN SELECT value FROM jsonb_array_elements(in_items) LOOP
        IF jsonb_typeof(item) IS DISTINCT FROM 'object' OR item - ARRAY['type_id','mode','rows','values'] <> '{}'
            OR NOT item ?& ARRAY['type_id','mode'] OR item->>'type_id' !~ '^1[0-9a-f]{4}$'
            OR item->>'mode' NOT IN ('shared','exclusive') OR item->>'mode' IS NULL
            OR item ? 'rows' AND (item ? 'values' OR jsonb_typeof(item->'rows') IS DISTINCT FROM 'array') THEN
            RAISE EXCEPTION 'Invalid data lock specification';
        END IF;
        SELECT * INTO t FROM a_type_map WHERE id=item->>'type_id' AND t_typ='t' AND pg_object_kind='table'
            AND typ IN ('md_document','md_catalog','md_settings','md_characteristic_type_plan','md_independent_info_register',
                        'md_info_register','md_accumulation_register','md_turnover_register');
        IF NOT FOUND THEN RAISE EXCEPTION 'Unpublished data lock namespace'; END IF;
        exclusive_mode := item->>'mode'='exclusive';
        is_object := t.typ IN ('md_document','md_catalog','md_settings','md_characteristic_type_plan');
        SELECT count(*) INTO dim_count FROM a_type_field_map WHERE owner_id=t.id AND field_typ='d';
        FOR row_value IN SELECT value FROM jsonb_array_elements(coalesce(item->'rows',jsonb_build_array(coalesce(item->'values','{}')))) LOOP
            IF jsonb_typeof(row_value) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'Lock row must be a field-id object'; END IF;
            names := '{}'; expressions := '{}'; ranged := false;
            FOR entry IN SELECT * FROM jsonb_each(row_value) LOOP
                SELECT * INTO f FROM a_type_field_map WHERE owner_id=t.id AND field_id=entry.key
                    AND CASE WHEN is_object THEN field_id='-1' ELSE field_typ='d' OR field_id='-13' END;
                IF NOT FOUND THEN RAISE EXCEPTION 'Field % is outside the lock namespace of %',entry.key,t.type_name; END IF;
                IF jsonb_typeof(entry.value)='object' AND entry.value ?| ARRAY['from','to'] THEN
                    IF NOT entry.value ?& ARRAY['from','to'] OR entry.value - ARRAY['from','to'] <> '{}' THEN RAISE EXCEPTION 'Invalid lock range'; END IF;
                    FOR bound IN SELECT value FROM jsonb_each(entry.value) LOOP
                        EXECUTE 'SELECT ' || a_conf_json_value_sql('field',f.field_type_id,f.field_typ,bound);
                    END LOOP;
                    ranged := true;
                ELSE
                    expressions := array_append(expressions,format('%L,to_jsonb(%s)',f.field_name,
                        a_conf_json_value_sql('field',f.field_type_id,f.field_typ,entry.value)));
                END IF;
                names := array_append(names,f.field_name::text);
            END LOOP;
            EXECUTE format('SELECT jsonb_build_object(%s)',array_to_string(expressions,',')) INTO typed_row;
            full_key := NOT ranged AND CASE WHEN is_object THEN names=ARRAY['ref$'] ELSE
                dim_count>0 AND cardinality(array_remove(names,'period$'))=dim_count END;
            wide := ranged OR names='{}' OR 'period$'=ANY(names) AND (NOT full_key OR t.typ='md_turnover_register')
                    OR NOT full_key AND cardinality(names)>1;
            names := array_remove(names,'period$');
            table_requests := table_requests || jsonb_build_object('id',t.id,'rel',t.type_name,'writes',exclusive_mode,'broad',wide);
            SELECT coalesce(jsonb_agg(to_jsonb(p)), '[]') INTO keys FROM a_data_lock_pairs(t.id,jsonb_build_array(typed_row),
                names,full_key,wide,exclusive_mode) p;
            key_requests := key_requests || keys;
        END LOOP;
    END LOOP;
    IF in_timeout_ms IS NOT NULL THEN PERFORM set_config('lock_timeout',in_timeout_ms::text,true); END IF;
    FOR lock_spec IN SELECT id,rel,bool_or(writes) AS writes,bool_or(broad) AS broad
        FROM jsonb_to_recordset(table_requests) r(id text,rel text,writes boolean,broad boolean)
        GROUP BY id,rel ORDER BY id LOOP
        EXECUTE format('LOCK TABLE %I.%I IN %s MODE',current_schema(),lock_spec.rel,
            CASE WHEN lock_spec.broad AND lock_spec.writes THEN 'SHARE ROW EXCLUSIVE' WHEN lock_spec.broad THEN 'SHARE'
                WHEN lock_spec.writes THEN 'ROW EXCLUSIVE' ELSE 'ACCESS SHARE' END);
    END LOOP;
    FOR lock_spec IN SELECT ns,k,bool_or(ex) AS exclusive_mode,bool_or(partial_reader) AS pr,bool_or(full_writer) AS fw
        FROM jsonb_to_recordset(key_requests) p(ns integer,k integer,ex boolean,partial_reader boolean,full_writer boolean)
        GROUP BY ns,k ORDER BY ns,k LOOP
        CALL a_take_data_lock_pair(lock_spec.ns,lock_spec.k,lock_spec.exclusive_mode,lock_spec.pr,lock_spec.fw);
    END LOOP;
    IF in_timeout_ms IS NOT NULL THEN PERFORM set_config('lock_timeout',old_timeout,true); END IF;
EXCEPTION WHEN deadlock_detected OR serialization_failure THEN RAISE;
WHEN lock_not_available THEN CALL a_log_error(result.msg,result.failed,'Data lock timed out (55P03)');
WHEN OTHERS THEN CALL a_log_error(result.msg,result.failed,SQLERRM);
END $locks$;

CREATE OR REPLACE PROCEDURE a_call_lock_register_dimensions(IN ctx a_ctx, INOUT result a_result, IN in_mode text,
    IN in_rows anyarray, IN in_timeout_ms integer DEFAULT NULL)
LANGUAGE plpgsql AS $typed$
DECLARE t record; pairs text; rows jsonb;
BEGIN
    IF result.failed THEN RETURN; END IF;
    SELECT tm.* INTO STRICT t FROM a_type_map tm JOIN pg_class c ON c.oid=tm.class_oid
        JOIN pg_type a ON a.typelem=c.reltype WHERE a.oid=pg_typeof(in_rows) AND tm.id ~ '^1[0-9a-f]{4}$'
        AND tm.typ IN ('md_info_register','md_independent_info_register','md_turnover_register','md_accumulation_register');
    SELECT string_agg(format('%L,(%s)->%L',f.field_id,a_conf_full_json_expr(t.id,'r',false),f.field_id),', ' ORDER BY f.attnum)
        INTO pairs FROM a_type_field_map f WHERE owner_id=t.id AND field_typ='d';
    EXECUTE format('SELECT coalesce(jsonb_agg(jsonb_build_object(%s)),''[]'') FROM unnest($1) r',pairs) INTO rows USING in_rows;
    CALL a_call_data_lock(ctx,result,jsonb_build_array(jsonb_build_object('type_id',t.id,'mode',in_mode,'rows',rows)),in_timeout_ms);
EXCEPTION WHEN deadlock_detected OR serialization_failure THEN RAISE;
WHEN OTHERS THEN CALL a_log_error(result.msg,result.failed,SQLERRM);
END $typed$;
REVOKE ALL ON FUNCTION a_data_lock_pairs(text,jsonb,text[],boolean,boolean,boolean,boolean) FROM PUBLIC,r1_runtime;
REVOKE ALL ON PROCEDURE a_lock_written_dimensions(text,jsonb), a_call_data_lock(a_ctx,a_result,jsonb,integer),
    a_call_lock_register_dimensions(a_ctx,a_result,text,anyarray,integer) FROM PUBLIC,r1_runtime;

CREATE OR REPLACE PROCEDURE a_lock_written_object(in_type_id text,in_ref uuid)
LANGUAGE plpgsql AS $object$
DECLARE rel name; pair record;
BEGIN
    SELECT type_name INTO STRICT rel FROM a_type_map WHERE id=in_type_id;
    EXECUTE format('LOCK TABLE %I.%I IN ROW EXCLUSIVE MODE',current_schema(),rel);
    FOR pair IN SELECT ns,k,ex FROM (VALUES
        (hashtext(current_schema() || ':space:' || in_type_id),0,false),
        (hashtext(current_schema() || ':object:' || in_type_id),hashtext(in_ref::text),true)) p(ns,k,ex) ORDER BY ns,k LOOP
        IF pair.ex THEN PERFORM pg_advisory_xact_lock(pair.ns,pair.k);
        ELSE PERFORM pg_advisory_xact_lock_shared(pair.ns,pair.k); END IF;
    END LOOP;
END $object$;
REVOKE ALL ON PROCEDURE a_lock_written_object(text,uuid) FROM PUBLIC,r1_runtime;

CREATE TABLE IF NOT EXISTS a_edit_lock (
    type_id text NOT NULL,
    target_key text NOT NULL,
    session_id a_session_uuid NOT NULL REFERENCES a_auth_session(id) ON DELETE CASCADE,
    form_id uuid NOT NULL,
    owner_user_ref a_auth_user_uuid NOT NULL,
    locked_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    expires_at timestamptz NOT NULL,
    PRIMARY KEY (type_id,target_key)
);
CREATE INDEX IF NOT EXISTS a_edit_lock_session_form_idx ON a_edit_lock(session_id,form_id);
CREATE INDEX IF NOT EXISTS a_edit_lock_expires_idx ON a_edit_lock(expires_at);
REVOKE ALL ON a_edit_lock FROM PUBLIC,r1_runtime;

CREATE OR REPLACE FUNCTION a_require_edit_session(ctx a_ctx) RETURNS void LANGUAGE plpgsql STABLE AS $session$
BEGIN
    IF ctx.current_user_ref IS NULL OR NOT EXISTS (SELECT FROM a_auth_session s WHERE s.id=ctx.session_id
        AND s.owner=ctx.real_user_ref AND s.expire>clock_timestamp() AND a_runtime_site_ref(s.site_id)=ctx.site) THEN
        RAISE EXCEPTION 'Active application session required for editing';
    END IF;
END $session$;

CREATE OR REPLACE PROCEDURE a_call_lock_data_for_edit(IN ctx a_ctx, INOUT result a_result, IN in_type_id text,
    IN in_target_key jsonb, IN in_expected_version bigint, IN in_form_id uuid, IN in_ttl_seconds integer DEFAULT 900,
    INOUT out_info jsonb DEFAULT NULL)
LANGUAGE plpgsql AS $edit$
DECLARE t record; target text; visible record; reply jsonb; statement text; held a_edit_lock%ROWTYPE;
    form uuid := coalesce(in_form_id,'00000000-0000-0000-0000-000000000000'); owner_name text; owner_email text;
BEGIN
    out_info := NULL;
    IF result.failed THEN RETURN; END IF;
    PERFORM a_require_edit_session(ctx);
    IF in_ttl_seconds IS NULL OR in_ttl_seconds NOT BETWEEN 60 AND 3600 THEN RAISE EXCEPTION 'Edit lock TTL must be 60..3600 seconds'; END IF;
    SELECT * INTO t FROM a_type_map WHERE id=in_type_id AND id ~ '^1[0-9a-f]{4}$' AND t_typ='t'
        AND ctx.site=ANY(sites) AND pg_object_kind='table' AND typ IN ('md_document','md_catalog','md_settings','md_characteristic_type_plan','md_independent_info_register');
    IF NOT FOUND THEN RAISE EXCEPTION 'Edit lock type unavailable for this site'; END IF;
    IF t.typ='md_independent_info_register' THEN
        IF in_expected_version IS NOT NULL THEN RAISE EXCEPTION 'Independent register rows have no object version'; END IF;
        CALL a_call_json_info_register_editor(ctx,result,in_type_id,'load',in_target_key,NULL,NULL,reply);
        IF result.failed THEN RETURN; END IF;
        target := (reply->'key')::text;
    ELSE
        IF jsonb_typeof(in_target_key) IS DISTINCT FROM 'string' THEN RAISE EXCEPTION 'Object reference required'; END IF;
        target := ((in_target_key #>> '{}')::uuid)::text;
        statement := format('SELECT count(*)::integer,jsonb_agg("version$") FROM %I.%I WHERE "ref$"=%L::uuid',current_schema(),t.type_name,target);
        SELECT * INTO visible FROM a_execute_rls_info_register_statement(statement,current_schema());
        IF visible.row_count <> 1 OR in_expected_version IS NOT NULL AND (visible.rows->>0)::bigint IS DISTINCT FROM in_expected_version THEN
            RAISE EXCEPTION 'Object was modified or deleted; reload before editing';
        END IF;
    END IF;
    IF NOT pg_try_advisory_xact_lock(hashtext(current_schema() || ':edit:' || in_type_id),hashtext(target)) THEN
        RAISE EXCEPTION 'Another transaction is acquiring this edit lock';
    END IF;
    PERFORM FROM a_edit_lock WHERE type_id=in_type_id AND target_key=target FOR UPDATE NOWAIT;
    INSERT INTO a_edit_lock AS l(type_id,target_key,session_id,form_id,owner_user_ref,expires_at)
        VALUES(in_type_id,target,ctx.session_id,form,ctx.current_user_ref,clock_timestamp()+make_interval(secs=>in_ttl_seconds))
        ON CONFLICT(type_id,target_key) DO UPDATE SET session_id=excluded.session_id,form_id=excluded.form_id,
            owner_user_ref=excluded.owner_user_ref,expires_at=excluded.expires_at,
            locked_at=CASE WHEN l.session_id=excluded.session_id AND l.form_id=excluded.form_id AND l.expires_at>clock_timestamp()
                           THEN l.locked_at ELSE excluded.locked_at END
        WHERE l.session_id=excluded.session_id AND l.form_id=excluded.form_id OR l.expires_at<=clock_timestamp()
           OR NOT EXISTS(SELECT FROM a_auth_session s WHERE s.id=l.session_id AND s.expire>clock_timestamp())
        RETURNING * INTO held;
    IF FOUND THEN
        out_info := jsonb_build_object('locked',true,'locked_at',held.locked_at,'expires_at',held.expires_at);
    ELSE
        SELECT * INTO STRICT held FROM a_edit_lock WHERE type_id=in_type_id AND target_key=target;
        SELECT name_from_vendor,email INTO owner_name,owner_email FROM a_auth_user WHERE id=held.owner_user_ref;
        out_info := jsonb_build_object('locked',false,'owner_user_ref',held.owner_user_ref,'owner_name',owner_name,'owner_email',owner_email,
            'locked_at',held.locked_at,'expires_at',held.expires_at,'same_session',held.session_id=ctx.session_id);
        CALL a_log_error(result.msg,result.failed,format('Object is locked for editing by %s since %s',owner_name,held.locked_at));
    END IF;
EXCEPTION WHEN serialization_failure OR deadlock_detected THEN RAISE;
WHEN OTHERS THEN CALL a_log_error(result.msg,result.failed,SQLERRM);
END $edit$;

CREATE OR REPLACE PROCEDURE a_call_unlock_data_for_edit(IN ctx a_ctx,INOUT result a_result,IN in_type_id text DEFAULT NULL,
    IN in_target_key jsonb DEFAULT NULL,IN in_form_id uuid DEFAULT NULL) LANGUAGE plpgsql AS $unlock$
DECLARE target text; t record;
BEGIN
    IF result.failed THEN RETURN; END IF;
    PERFORM a_require_edit_session(ctx);
    IF in_type_id IS NOT NULL THEN
        SELECT * INTO STRICT t FROM a_type_map WHERE id=in_type_id AND ctx.site=ANY(sites);
        IF in_target_key IS NOT NULL THEN
            target := CASE WHEN t.typ='md_independent_info_register' THEN
                a_info_register_editor_key(t.id,a_info_register_period_row(in_target_key,t.register_periodicity))::text
                ELSE ((in_target_key #>> '{}')::uuid)::text END;
        END IF;
    ELSIF in_target_key IS NOT NULL THEN RAISE EXCEPTION 'Target key requires a type'; END IF;
    DELETE FROM a_edit_lock WHERE session_id=ctx.session_id AND form_id=coalesce(in_form_id,'00000000-0000-0000-0000-000000000000')
        AND (in_type_id IS NULL OR type_id=in_type_id) AND (target IS NULL OR target_key=target);
EXCEPTION WHEN serialization_failure OR deadlock_detected THEN RAISE;
WHEN OTHERS THEN CALL a_log_error(result.msg,result.failed,SQLERRM);
END $unlock$;

CREATE OR REPLACE PROCEDURE a_call_renew_edit_locks(IN ctx a_ctx,INOUT result a_result,IN in_form_id uuid,IN in_ttl_seconds integer DEFAULT 900)
LANGUAGE plpgsql AS $renew$
BEGIN
    IF result.failed THEN RETURN; END IF;
    PERFORM a_require_edit_session(ctx);
    IF in_ttl_seconds IS NULL OR in_ttl_seconds NOT BETWEEN 60 AND 3600 THEN RAISE EXCEPTION 'Edit lock TTL must be 60..3600 seconds'; END IF;
    UPDATE a_edit_lock SET expires_at=clock_timestamp()+make_interval(secs=>in_ttl_seconds)
        WHERE session_id=ctx.session_id AND form_id=coalesce(in_form_id,'00000000-0000-0000-0000-000000000000') AND expires_at>clock_timestamp();
    IF NOT FOUND THEN RAISE EXCEPTION 'Edit lock expired; acquire it again'; END IF;
EXCEPTION WHEN serialization_failure OR deadlock_detected THEN RAISE;
WHEN OTHERS THEN CALL a_log_error(result.msg,result.failed,SQLERRM);
END $renew$;
REVOKE ALL ON FUNCTION a_require_edit_session(a_ctx) FROM PUBLIC,r1_runtime;
REVOKE ALL ON PROCEDURE a_call_lock_data_for_edit(a_ctx,a_result,text,jsonb,bigint,uuid,integer,jsonb),
    a_call_unlock_data_for_edit(a_ctx,a_result,text,jsonb,uuid),a_call_renew_edit_locks(a_ctx,a_result,uuid,integer) FROM PUBLIC,r1_runtime;
