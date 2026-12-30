--<<MD
-- Trigger type: on_configuration_pre_policies
-- Trigger OnConfigurationPrePolicies: fixture
--MD>>
CREATE SEQUENCE IF NOT EXISTS fixture_admissions;
CREATE SEQUENCE IF NOT EXISTS fixture_witness;
CREATE TABLE IF NOT EXISTS fixture_events (
    operation text NOT NULL, details jsonb NOT NULL,
    seq bigint GENERATED ALWAYS AS IDENTITY, writer xid8 NOT NULL DEFAULT pg_current_xact_id()
);
CREATE TABLE IF NOT EXISTS fixture_flags (
    key text PRIMARY KEY, value jsonb NOT NULL
);
CREATE OR REPLACE FUNCTION fixture_flag(option_name text) RETURNS jsonb LANGUAGE sql AS $body$
    SELECT value FROM fixture_flags WHERE key=option_name;
$body$;
CREATE OR REPLACE PROCEDURE fixture_command(ctx a_ctx, INOUT result a_result, subject uuid, cmd jsonb)
LANGUAGE plpgsql AS $body$
DECLARE saved jsonb; rows jsonb; removed boolean; audit jsonb;
BEGIN
    CASE cmd->>'action'
        WHEN 'save' THEN
            CALL a_call_json_save_obj(ctx,result,fixture_type(cmd->>'table'),cmd->'fields',saved,
                NULL,NULL,coalesce((cmd->>'load')::boolean,false));
        WHEN 'delete' THEN
            CALL a_delete_obj_tracked(ctx,result,fixture_type(cmd->>'table'),(cmd->>'ref')::uuid,
                (cmd->>'version')::bigint,coalesce((cmd->>'load')::boolean,false),removed,audit);
            IF NOT removed THEN RAISE EXCEPTION 'Fixture removal refused'; END IF;
        WHEN 'set' THEN
            rows:=coalesce(cmd->'rows','[]');
            CALL a_call_json_register_set(ctx,result,fixture_type(cmd->>'table'),coalesce(cmd->>'op','replace'),
                coalesce((cmd->>'recorder')::uuid,subject),rows,saved,NULL,coalesce((cmd->>'load')::boolean,false));
        WHEN 'group' THEN
            CALL a_call_json_info_register(ctx,result,fixture_type(cmd->>'table'),coalesce(cmd->>'op','write'),
                cmd->'rows','{}',saved,NULL,coalesce((cmd->>'load')::boolean,false));
        WHEN 'record' THEN
            CALL a_exchange_record_changes(ctx,cmd->>'plan',ARRAY[(cmd->>'node')::uuid],cmd->>'table',cmd->'keys');
        WHEN 'clear' THEN
            CALL a_exchange_delete_change_records(ctx,cmd->>'plan',ARRAY[(cmd->>'node')::uuid],cmd->>'table',cmd->'keys');
        WHEN 'catch_record' THEN
            BEGIN
                CALL a_exchange_record_changes(ctx,cmd->>'plan',ARRAY[(cmd->>'node')::uuid],cmd->>'table',cmd->'keys');
            EXCEPTION WHEN OTHERS THEN NULL;
            END;
        ELSE RAISE EXCEPTION 'Unknown nested statement';
    END CASE;
END;
$body$;
REVOKE ALL ON PROCEDURE fixture_command(a_ctx,a_result,uuid,jsonb) FROM PUBLIC,r1_runtime;

CREATE OR REPLACE PROCEDURE fixture_step(ctx a_ctx, INOUT result a_result, step_name text)
LANGUAGE plpgsql AS $body$
DECLARE cmd jsonb;
BEGIN
    FOR cmd IN SELECT value FROM jsonb_array_elements(fixture_flag(step_name)) LOOP
        CALL fixture_command(ctx,result,NULL,cmd);
        IF result.failed THEN RAISE EXCEPTION 'Fixture write denied %',result.msg; END IF;
    END LOOP;
END;
$body$;
REVOKE ALL ON PROCEDURE fixture_step(a_ctx,a_result,text) FROM PUBLIC,r1_runtime;

-- Only the server-side fixture administrator sets these decisions. Neither
-- the file nor the operation parameters supply an action or a function name.
CREATE OR REPLACE FUNCTION fixture_item(ctx a_ctx, event jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $body$
DECLARE rules jsonb:=fixture_flag(event->>'direction'); choice jsonb;
    saved jsonb; result a_result:=(false,'{}',false)::a_result;
BEGIN
    choice:=coalesce(rules->'by_change'->(event#>>'{item,change_id}'),
        rules->(event->>'target'),rules->(event->>'kind'),rules->'*','{}');
    IF choice ? 'pending' THEN
        choice:=CASE WHEN event->'registration'='null' THEN coalesce(choice->'free','{}') ELSE choice->'pending' END;
    END IF;
    IF event->>'direction'='receive' AND rules ? 'trace_key' THEN
        IF (event#>'{key,-1}',event#>'{data,0,ref$}',jsonb_array_length(event->'local')) IS DISTINCT FROM
            (rules->'trace_key',rules->'trace_key',(rules->>'previous')::integer) THEN
            RAISE EXCEPTION 'Incorrect identity or previous row at receive';
        END IF;
        PERFORM nextval('fixture_witness');
    END IF;
    IF fixture_flag('observe_items')='true' THEN
        INSERT INTO fixture_events VALUES ('item',event||jsonb_build_object('choice',choice,'actor',ctx.current_user_ref));
    END IF;
    IF event->>'direction'='send' AND event->>'target'='test_partner'
        AND event#>>'{key,-1}'=fixture_flag('during_send')->>'-1' THEN
        CALL a_call_json_save_obj(ctx,result,
            fixture_type('test_partner'),
            fixture_flag('during_send'),saved,NULL,NULL,false);
        IF result.failed THEN RAISE EXCEPTION 'Fixture write denied %',result.msg; END IF;
    END IF;
    IF event->>'direction'='receive' THEN CALL fixture_step(ctx,result,'during_receive'); END IF;
    RETURN choice;
END;
$body$;
REVOKE ALL ON FUNCTION fixture_item(a_ctx,jsonb) FROM PUBLIC,r1_runtime;
CREATE OR REPLACE FUNCTION fixture_callback(direction text) RETURNS regprocedure LANGUAGE sql AS $body$
    SELECT CASE WHEN fixture_flag(direction) IS NOT NULL OR fixture_flag('observe_items')='true'
        THEN 'fixture_item(a_ctx,jsonb)'::regprocedure END;
$body$;

CREATE OR REPLACE PROCEDURE fixture_boundary(ctx a_ctx, action text)
LANGUAGE plpgsql AS $body$
BEGIN
    CASE action
        WHEN 'commit' THEN COMMIT;
        WHEN 'rollback' THEN ROLLBACK;
        WHEN 'commit_api' THEN CALL a_custom_commit_transaction(ctx);
        WHEN 'rollback_api' THEN CALL a_custom_rollback_transaction(ctx);
        WHEN 'error' THEN RAISE EXCEPTION 'Private handler detail';
        WHEN 'yield' THEN PERFORM a_hook_yield(ctx,1,'{}','{}');
        WHEN 'caught' THEN
            BEGIN
                PERFORM a_hook_yield(ctx,1,'{}','{}');
            EXCEPTION WHEN OTHERS THEN NULL;
            END;
        ELSE NULL;
    END CASE;
END;
$body$;
CREATE OR REPLACE PROCEDURE fixture_after_call(ctx a_ctx, INOUT result a_result, action text)
LANGUAGE plpgsql AS $body$
BEGIN
    INSERT INTO fixture_events VALUES (action, jsonb_build_object('user',ctx.current_user_ref));
    CALL fixture_boundary(ctx,fixture_flag('after_'||action)#>>'{}');
    IF fixture_flag('after_'||action)='"deny"' THEN
        CALL a_log_error(result.msg,result.failed,'Private handler refusal');
    END IF;
END;
$body$;
CREATE OR REPLACE FUNCTION fixture_type(n text) RETURNS text LANGUAGE sql STABLE AS $body$
    SELECT id FROM a_type_map WHERE type_name=n AND t_typ='t';
$body$;
-- Ordinary configured handlers run through the published dispatcher. Flags
-- are private to a disposable database. Limit nested actions to one level,
-- while always observing the public operation context in child handlers.
CREATE OR REPLACE PROCEDURE fixture_event(ctx a_ctx, INOUT result a_result, event_name text, event_data jsonb, INOUT object_row anyelement)
LANGUAGE plpgsql AS $body$
DECLARE
    target text := event_data->>'type_id';
    subject uuid := coalesce(event_data->>'ref',event_data->>'recorder')::uuid;
    opt jsonb := fixture_flag(event_name);
    initial jsonb := a_exchange_write_context();
    affected integer;
    rule jsonb;
    cmd jsonb;
    node uuid;
    table_name text;
    item jsonb;
    rows jsonb;
    nested_ctx jsonb;
    part text;
    snapshots jsonb:='{}';
    patch jsonb;
BEGIN
    SELECT type_name INTO STRICT table_name FROM a_type_map WHERE id=target;
    IF table_name='test_partner' AND to_regclass('test_partner$chngr') IS NOT NULL THEN
        SELECT count(*) INTO affected FROM test_partner$chngr WHERE ref$=subject;
    END IF;
    IF opt IS NOT NULL AND coalesce(opt->>'table',table_name)=table_name AND
        (NOT opt ? 'ref' OR (opt->>'ref')::uuid=subject) AND
        (NOT opt ? 'load' OR coalesce(initial->'load_mode',event_data->'load_mode')=opt->'load') AND
        (a_exchange_current_scope()).depth=coalesce((opt->>'depth')::int,1) THEN
        IF opt ? 'trace_load' THEN PERFORM nextval('fixture_witness'); END IF;
        IF opt ? 'lookup' THEN
            node:=a_exchange_find_by_code(ctx,opt->>'plan',opt->>'lookup');
            event_data:=event_data||jsonb_build_object('found',node);
        END IF;
        IF opt ? 'observe_version' THEN
            affected:=(to_jsonb(object_row)->>'version$')::integer;
            event_data:=event_data||jsonb_build_object('seen_version',affected);
        END IF;
        IF opt ? 'observe_receipt' THEN
            SELECT event_data||jsonb_build_object('receipt',jsonb_build_object(
                'key',k.val,'registration',a_exchange_pending(x.plan_type_id,x.peer,k.key_id)))
                INTO STRICT event_data
                FROM a_exchange_context x JOIN a_exchange_key k ON k.key_id=x.active_key
                WHERE x.pid=pg_backend_pid() AND x.xid=pg_current_xact_id();
        END IF;
        IF opt ? 'other_recorder' THEN
            IF table_name<>'test_movements' OR event_name<>'on_write' OR NOT EXISTS(
                SELECT FROM fixture_events WHERE operation='on_write' AND details->>'table'=table_name
                    AND details->>'recorder'=opt->>'other_recorder' AND writer=pg_current_xact_id()) THEN
                RAISE EXCEPTION 'Expected OnWrite of first recorder';
            END IF;
            PERFORM nextval('fixture_witness');
        END IF;
        IF opt ? 'witness' THEN
            IF NOT EXISTS(SELECT FROM test_partner WHERE ref$=(opt->>'witness')::uuid) OR
                EXISTS(SELECT FROM test_partner$chngr WHERE message_no$=1 AND node_ref$=(initial->>'sender')::uuid) THEN
                RAISE EXCEPTION 'Unexpected write order';
            END IF;
            PERFORM nextval('fixture_witness');
        END IF;
        IF opt ? 'source' THEN
            CALL a_exchange_set_sender(ctx,opt#>>'{source,plan}',(opt#>>'{source,node}')::uuid);
        END IF;
        FOR rule IN SELECT value FROM jsonb_array_elements(opt->'recipients') LOOP
            CASE
                WHEN rule ? 'clear' THEN CALL a_exchange_clear_recipients();
                WHEN rule ? 'auto' THEN CALL a_exchange_auto_fill((rule->>'auto')::boolean);
                ELSE
                    node:=CASE WHEN rule ? 'sender' THEN (initial->>'sender')::uuid
                        WHEN rule ? 'self' THEN a_exchange_this_node(rule->>'plan')
                        ELSE (rule->>'node')::uuid END;
                    CALL a_exchange_recipient(rule->>'plan',node,coalesce((rule->>'include')::boolean,true));
            END CASE;
        END LOOP;
        IF opt ? 'permission' THEN
            UPDATE app_user SET description$=opt->>'permission' WHERE ref$=ctx.current_user_ref;
        END IF;
        IF event_name='before_write' AND opt->'strict_parent'='true' AND table_name='test_folder' THEN
            node:=(to_jsonb(object_row)->>'parent$')::uuid;
            IF a_parent_hierarchy_error(table_name,subject,node,true) IS NOT NULL THEN
                CALL a_log_error(result.msg,result.failed,'Cycle forbidden by this configuration');
            END IF;
        END IF;
        IF event_name='before_write' AND opt->'strict_code'='true' AND table_name='test_partner' THEN
            SELECT count(*) INTO affected FROM test_partner WHERE code$=to_jsonb(object_row)->>'code$' AND ref$<>subject;
            IF affected>0 THEN CALL a_log_error(result.msg,result.failed,'Duplicate forbidden by this configuration'); END IF;
        END IF;
        IF opt ? 'rewrite' AND NOT (event_data ? 'original_keys') THEN
            patch:=CASE opt->>'rewrite'
                WHEN 'version' THEN jsonb_build_object('version$',(opt->>'version')::bigint)
                WHEN 'description' THEN jsonb_build_object('description$',opt->>'value')
                WHEN 'sent' THEN '{"sent_no$":5}'::jsonb
                WHEN 'mark' THEN '{"is_deleted$":true}'::jsonb
                WHEN 'unpost' THEN '{"posted$":false}'::jsonb
                WHEN 'date' THEN '{"date$":"2026-12-19T00:00:00"}'::jsonb
                WHEN 'identity' THEN '{"predefined_name$":"forged$"}'::jsonb
                WHEN 'line' THEN jsonb_build_object('lines$',jsonb_set(to_jsonb(object_row)->'lines$','{0,text$}',opt->'value'))
                WHEN 'order' THEN jsonb_build_object('lines$',jsonb_build_array(
                    to_jsonb(object_row)#>'{lines$,1}',to_jsonb(object_row)#>'{lines$,0}'))
            END;
            IF patch IS NULL THEN RAISE EXCEPTION 'Unknown object rewrite'; END IF;
            object_row:=jsonb_populate_record(object_row,patch);
        ELSIF opt ? 'rewrite' THEN
            rows:='[]';
            FOR item IN SELECT value FROM jsonb_array_elements(to_jsonb(object_row)) LOOP
                patch:='{}';
                CASE opt->>'rewrite'
                    WHEN 'dimension' THEN
                        IF item->>'key_code$'=opt->>'old' THEN patch:=jsonb_build_object('key_code$',opt->>'key'); END IF;
                    WHEN 'repair_code' THEN
                        IF (item->>'value$')::numeric=(opt->>'value')::numeric THEN patch:=jsonb_build_object('key_code$',opt->>'code'); END IF;
                    WHEN 'row_recorder' THEN
                        IF item->>'rn$'='2' THEN patch:=jsonb_build_object('recorder$',opt->>'recorder'); END IF;
                    WHEN 'period' THEN patch:=jsonb_build_object('period$',(opt->>'date')::timestamp);
                    WHEN 'key' THEN patch:=jsonb_build_object('org$',opt->>'org');
                    WHEN 'value' THEN patch:=jsonb_build_object('value$',(opt->>'value')::numeric);
                    WHEN 'one_row' THEN CONTINUE WHEN item->>'key_code$'=opt->>'key';
                    WHEN 'drop' THEN CONTINUE;
                    WHEN 'duplicate','extra_rate','new_stock' THEN NULL;
                    ELSE RAISE EXCEPTION 'Unknown rewrite';
                END CASE;
                rows:=rows||jsonb_build_array(item||patch);
            END LOOP;
            IF opt->>'rewrite'='new_stock' THEN
                rows:=rows||jsonb_build_object('recorder$',subject,'rn$',1,'active$',true,'period$',timestamp '2026-12-19',
                    'is_debit$',true,'article$','added','value$',7);
            ELSIF opt->>'rewrite'='extra_rate' THEN
                rows:=rows||jsonb_build_object('org$',opt->>'org','key_code$',opt->>'key','value$',(opt->>'value')::numeric);
            ELSIF opt->>'rewrite'='duplicate' THEN
                rows:=rows||rows;
            END IF;
            EXECUTE format('SELECT ARRAY(SELECT r FROM jsonb_populate_recordset(NULL::%I,$1) r)',table_name) INTO object_row USING rows;
        END IF;
        FOR cmd IN SELECT value FROM jsonb_array_elements(opt->'nested') LOOP
            nested_ctx:=a_exchange_write_context();
            CALL fixture_command(ctx,result,subject,cmd);
            IF result.failed THEN RETURN; END IF;
            IF nested_ctx IS DISTINCT FROM a_exchange_write_context() THEN RAISE EXCEPTION 'Leaked nested scope'; END IF;
        END LOOP;
        IF opt ? 'boundary' THEN CALL fixture_boundary(ctx,opt->>'boundary'); END IF;
        IF opt ? 'forbidden_description' AND table_name='test_partner' AND event_name='on_write' AND
            EXISTS (SELECT FROM test_partner WHERE ref$=subject AND description$=opt->>'forbidden_description')
        THEN CALL a_log_error(result.msg,result.failed,'Forbidden description'); END IF;
        IF opt ? 'deny' THEN CALL a_log_error(result.msg,result.failed,'Fixture refused change'); END IF;
    END IF;
    IF event_data ? 'original_keys' THEN
        FOREACH part IN ARRAY ARRAY['old_rows', CASE event_name WHEN 'before_write' THEN 'new_rows' ELSE 'stored_rows' END] LOOP
            rows:=CASE part WHEN 'old_rows' THEN event_data->part ELSE to_jsonb(object_row) END;
            IF jsonb_typeof(rows)='array' THEN
                SELECT coalesce(jsonb_agg(value ORDER BY value),'[]') INTO rows FROM jsonb_array_elements(rows);
            END IF;
            snapshots:=snapshots||jsonb_build_object(part,rows);
        END LOOP;
        event_data:=(event_data-'old_rows')||jsonb_build_object('snapshots',snapshots);
    END IF;
    INSERT INTO fixture_events VALUES (event_name,event_data||jsonb_build_object(
        'table',table_name,'initial',initial,'current',a_exchange_write_context(),'pending',affected));
END;
$body$;

-- Delete events retain their own relation context.
CREATE OR REPLACE PROCEDURE fixture_event(ctx a_ctx, INOUT result a_result, event_name text, event_data jsonb)
LANGUAGE plpgsql AS $body$
DECLARE unused jsonb;
BEGIN
    CALL fixture_event(ctx,result,event_name,event_data,unused);
END;
$body$;
