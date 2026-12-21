-- Invoker-only harness for PG fixtures. No schema crossing, no fake identity
-- in the integration path. Cross-boundary calls use a_call_runtime separately.
CREATE FUNCTION pg_temp.lab_ctx(login text DEFAULT '1@localhost') RETURNS a_ctx LANGUAGE plpgsql AS $$
DECLARE c a_ctx;
BEGIN
    SELECT s.id,a_auth_session_user(encode(s.token_hash,'hex'),2::smallint,'www'),u.email
        INTO STRICT c.session_id,c.current_user_ref,c.email
        FROM a_auth_session s JOIN a_auth_user u ON u.id=s.owner
        WHERE s.site_id=2 AND u.email=login;
    IF c.current_user_ref IS NULL THEN RAISE EXCEPTION 'Test session not admitted'; END IF;
    c.real_user_ref:=c.current_user_ref;
    c.site:=a_runtime_site_ref(2::smallint);
    c.request_id:=gen_random_uuid();
    c.request_mode:='www';
    SELECT debug INTO c.is_debug FROM a_auth_user WHERE id=c.current_user_ref;
    CALL a_set_user_context(c);
    RETURN c;
END $$;
CREATE FUNCTION pg_temp.tid(n text) RETURNS text LANGUAGE sql STABLE AS $$
    SELECT id FROM a_exchange_type WHERE name=n;
$$;
CREATE FUNCTION pg_temp.write_obj(n text, fields jsonb, loading boolean DEFAULT false)
RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE ctx a_ctx:=pg_temp.lab_ctx(); res a_result:=(false,'{}',false)::a_result; saved jsonb;
BEGIN
    CALL a_call_json_save_obj(ctx,res,pg_temp.tid(n),fields,saved,NULL,NULL,loading);
    IF res.failed OR saved->>'-1' IS NULL THEN RAISE EXCEPTION 'Object write refused: %',res.msg; END IF;
    RETURN (saved->>'-1')::uuid;
END $$;
CREATE FUNCTION pg_temp.delete_obj(n text, object_ref uuid, loading boolean DEFAULT false)
RETURNS boolean LANGUAGE plpgsql AS $$
DECLARE ctx a_ctx:=pg_temp.lab_ctx(); res a_result:=(false,'{}',false)::a_result; removed boolean; audit jsonb; v bigint;
BEGIN
    EXECUTE format('SELECT version$ FROM %I.%I WHERE ref$=$1',current_schema(),n) INTO v USING object_ref;
    CALL a_delete_obj_tracked(ctx,res,pg_temp.tid(n),object_ref,v,loading,removed,audit);
    IF res.failed THEN RAISE EXCEPTION 'Object deletion refused: %',res.msg; END IF;
    RETURN removed;
END $$;
CREATE FUNCTION pg_temp.group_rows(n text, rows jsonb, op text DEFAULT 'write', loading boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE ctx a_ctx:=pg_temp.lab_ctx(); res a_result:=(false,'{}',false)::a_result; saved jsonb;
BEGIN
    CALL a_call_json_info_register(ctx,res,pg_temp.tid(n),op,rows,'{}',saved,NULL,loading);
    IF res.failed THEN RAISE EXCEPTION 'Independent register refused: %',res.msg; END IF;
    RETURN saved;
END $$;
CREATE FUNCTION pg_temp.movements(n text, doc uuid, rows jsonb, op text DEFAULT 'replace', loading boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE ctx a_ctx:=pg_temp.lab_ctx(); res a_result:=(false,'{}',false)::a_result; saved jsonb;
BEGIN
    CALL a_call_json_register_set(ctx,res,pg_temp.tid(n),op,doc,rows,saved,NULL,loading);
    IF res.failed THEN RAISE EXCEPTION 'Recorder set refused: %',res.msg; END IF;
    RETURN saved;
END $$;
CREATE FUNCTION pg_temp.export_message(p text,node uuid,cycle uuid,request uuid,
    filter jsonb DEFAULT NULL,retry bigint DEFAULT 0,dictionary uuid DEFAULT NULL,login text DEFAULT '1@localhost')
RETURNS text LANGUAGE plpgsql AS $$
DECLARE ctx a_ctx:=pg_temp.lab_ctx(login); res a_result:=(false,'{}',false)::a_result; body text;
BEGIN
    CALL a_exchange_export_message(ctx,res,p,node,cycle,request,body,filter,retry,dictionary,fixture_callback('send'));
    IF res.failed THEN RAISE EXCEPTION 'Export refused: %',res.msg; END IF;
    RETURN body;
END $$;
CREATE FUNCTION pg_temp.import_message(p text,body text,numbers text DEFAULT NULL,remove_numbered boolean DEFAULT true)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE ctx a_ctx:=pg_temp.lab_ctx(); res a_result:=(false,'{}',false)::a_result; summary jsonb;
    state jsonb; sender uuid;
BEGIN
    CALL a_exchange_read_message(ctx,p,body,state,numbers,remove_numbered);
    sender:=(state->>'sender')::uuid;
    IF remove_numbered AND (state->>'ack')::bigint>0 THEN
        CALL a_exchange_delete_change_records(ctx,p,ARRAY[sender],NULL,NULL,(state->>'ack')::bigint);
    END IF;
    CALL a_exchange_apply_items(ctx,res,p,sender,body::jsonb->'items',summary,fixture_callback('receive'),
        coalesce(fixture_flag('source_role')#>>'{}','universal'));
    CALL a_exchange_end_read(p,sender,(state->>'number')::bigint);
    IF res.failed THEN
        RAISE EXCEPTION 'Import refused: %',res.msg;
    END IF;
    RETURN summary;
END $$;
-- Compare rows, including empty groups and history, through an independent
-- connection. No serialization of auth sessions or application credentials.
CREATE FUNCTION pg_temp.lab_snapshot() RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE tab name; total bigint; digest text; result jsonb:='{}';
BEGIN
    FOR tab IN
        SELECT relname FROM pg_class WHERE relnamespace=current_schema()::regnamespace
          AND relkind='r' AND (relname ~ '^(test_|manual_|assignments$|fixture_events$|revised_|exchange_nodes$|other_nodes$|a_exchange_)'
              OR right(relname,6)='$chngr')
        ORDER BY relname
    LOOP
        EXECUTE format('SELECT count(*),encode(sha256(convert_to(
            string_agg(to_jsonb(t)::text,chr(10) ORDER BY to_jsonb(t)::text COLLATE "C"),''UTF8'')),''hex'')
            FROM %I.%I t',current_schema(),tab) INTO total,digest;
        IF total>0 THEN result:=result||jsonb_build_object(tab,jsonb_build_array(total,digest)); END IF;
    END LOOP;
    RETURN result;
END $$;

CREATE FUNCTION pg_temp.marked(ref uuid,dry_run boolean,login text DEFAULT '1@localhost')
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE ctx a_ctx:=pg_temp.lab_ctx(login); res a_result:=(false,'{}',false)::a_result; output jsonb;
BEGIN
    CALL a_call_delete_marked_objects(ctx,res,ARRAY[ref],dry_run,output);
    IF res.failed THEN RAISE EXCEPTION 'Marked deletion failed: %',res.msg; END IF;
    RETURN output;
END $$;

CREATE FUNCTION pg_temp.edit_info(n text, k jsonb, patch jsonb, operation text DEFAULT 'update')
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE ctx a_ctx:=pg_temp.lab_ctx(); res a_result:=(false,'{}',false)::a_result; saved jsonb; prior jsonb;
BEGIN
    CALL a_call_json_info_register_editor(ctx,res,pg_temp.tid(n),'load',k,NULL,NULL,prior);
    IF res.failed THEN RAISE EXCEPTION 'Load refused: %',res.msg; END IF;
    CALL a_call_json_info_register_editor(ctx,res,pg_temp.tid(n),operation,k,prior->'expected',patch,saved);
    IF res.failed THEN RAISE EXCEPTION 'Edit refused: %',res.msg; END IF;
    RETURN saved;
END $$;
