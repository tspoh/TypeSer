-- Run against a disposable, published Tasks template. All fixture data rolls back.
BEGIN;
SET LOCAL search_path = demo_typeser, pg_temp;
DO $verify$
DECLARE
    guest uuid;
    member uuid := a_uuid_v7('0001');
    corporate uuid := a_uuid_v7('0001');
    actor uuid;
    deployment text;
    blocked boolean;
    reason text := 'This online demo is read-only. Its source code is open, and you can run it locally to make changes.';
    ctx a_ctx;
    admission a_result;
    operation record;
    request site_http_request;
    response site_http_response;
    rpc jsonb;
    reply jsonb;
    request_ref text;
    title text;
    entry_id integer;
    entry_site smallint;
    cookie_hash text;
    upload_payload varchar;
BEGIN
    IF current_database() <> 'hosted_write_verification' OR NOT a_configuration_is_published() THEN
        RAISE EXCEPTION 'This check requires a published Tasks template in hosted_write_verification';
    END IF;
    SELECT id INTO STRICT guest FROM a_auth_user WHERE email = '<undefined>';
    SELECT id,site_id INTO STRICT entry_id,entry_site FROM app.entity_root_entry_point
        WHERE schema=current_schema() AND request_mode='www' AND NOT deleted ORDER BY site_id,id LIMIT 1;
    INSERT INTO a_auth_user(id,email,name_from_vendor,version,corp)
        VALUES (member,'member@example.test','Member',0,false),(corporate,'employee@example.test','Employee',0,true);
    INSERT INTO app_user(ref$,description$,version$) VALUES (member,'Member',0),(corporate,'Employee',0);
    -- Both have ordinary business permission. The hosted rule must still refuse the member.
    INSERT INTO demo_request_permission(user$,can_edit_requests$) VALUES (member,true),(corporate,true);
    cookie_hash := encode(sha256(convert_to(gen_random_uuid()::text,'UTF8')),'hex');
    INSERT INTO a_auth_session(id,owner,site_id,token_hash,expire,version)
        VALUES (a_uuid_v7('0002'),member,entry_site,decode(cookie_hash,'hex'),now()+interval '1 hour',0);
    request.method$ := 'POST';
    request.path$ := '/api/runtime-mcp/open-ai';
    request.origin$ := 'http://localhost';
    request.query$ := '';
    request.headers$ := '{}';
    FOREACH deployment IN ARRAY ARRAY['qa','prod','dev','training'] LOOP
        PERFORM set_config('typeser.environment',deployment,true);
        FOREACH actor IN ARRAY ARRAY[guest,member,corporate] LOOP
            blocked := deployment IN ('qa','prod') AND actor <> corporate;
            ctx.request_mode := 'www'; ctx.is_debug := false;
            ctx.real_user_ref := actor; ctx.current_user_ref := actor;
            SELECT email INTO STRICT ctx.email FROM a_auth_user WHERE id=actor;
            ctx.session_id := CASE WHEN actor <> guest THEN a_uuid_v7('0002') END;
            ctx.site := a_runtime_site_ref(2::smallint);
            CALL a_set_user_context(ctx);
            FOR operation IN SELECT * FROM (VALUES
                ('save_obj','{}'::jsonb,true), ('delete_obj','{}',true),
                ('info_register','{"operation":"create"}',true), ('info_register','{"operation":"update"}',true),
                ('info_register','{"operation":"delete"}',true), ('info_register','{"operation":"load"}',false),
                ('info_register','{"operation":"read"}',false), ('view','{}',false),
                ('info_register','{"operation":"unknown"}',true),
                ('get_obj','{}',false), ('choice','{}',false), ('characteristics','{}',false),
                ('blob-read','{}',false), ('web_socket','{"phase":"complete"}',true),
                ('web_socket','{"phase":"poll"}',false), ('web_socket','{"phase":"open"}',false),
                ('custom_trigger','{"trigger_id":82,"value":{}}',true),
                ('custom_trigger','{"trigger_id":81,"value":{}}',true),
                ('custom_trigger','{"trigger_id":80,"value":{}}',true),
                ('custom_trigger','{"trigger_id":83,"value":{}}',false),
                ('unclassified_command','{}',true)
            ) AS cases(proc,input,mutates) LOOP
                ctx.proc := operation.proc;
                admission := ROW(false,ARRAY[]::text[],false)::a_result;
                CALL a_prepare_request_dispatch(ctx,admission,operation.input);
                CALL a_run_on_user_request_triggers(ctx,admission);
                IF admission.failed IS DISTINCT FROM (blocked AND operation.mutates)
                    OR (admission.failed AND NOT EXISTS (SELECT FROM unnest(admission.msg) m WHERE strpos(m,reason)>0)) THEN
                    RAISE EXCEPTION '% / % / % %: %',deployment,ctx.email,operation.proc,operation.input,admission;
                END IF;
            END LOOP;

            IF blocked THEN
                CALL a_admit_blob_write('www',entry_site,entry_id,'http://localhost:' || (entry_id+1),
                    CASE WHEN actor=member THEN cookie_hash ELSE '' END,'{}','',reply);
                IF reply->>'ok' IS DISTINCT FROM '0' OR strpos(reply::text,reason)=0 OR to_regclass('pg_temp.a_blob_admission') IS NOT NULL THEN
                    RAISE EXCEPTION '% / % admitted a multipart upload: %',deployment,ctx.email,reply;
                END IF;
            END IF;

            ctx.site := a_runtime_site_ref(3::smallint);
            ctx.proc := 'custom_trigger'; ctx.dispatch_target := 'event_mcp';
            title := 'Hosted access test ' || deployment || ' ' || ctx.email;
            rpc := jsonb_build_object('jsonrpc','2.0','id',1,'method','tools/call','params',
                jsonb_build_object('name','create_request','arguments',jsonb_build_object('title',title)));
            request.body$ := rpc::text;
            CALL a_mcp_exchange(ctx,request,response);
            reply := response.body$::jsonb;
            IF actor = guest THEN
                IF response.status$ <> 401 OR NOT response.headers$::jsonb ? 'WWW-Authenticate'
                    OR reply->>'error' IS DISTINCT FROM 'invalid_token'
                    OR reply->>'error_description' IS DISTINCT FROM (CASE WHEN blocked THEN reason END) THEN
                    RAISE EXCEPTION '% guest challenge: %',deployment,response;
                END IF;
            ELSIF blocked THEN
                IF response.status$ <> 200 OR reply#>'{result,isError}' IS DISTINCT FROM 'true'::jsonb
                    OR reply#>>'{result,content,0,text}' IS DISTINCT FROM reason THEN
                    RAISE EXCEPTION '% denied tool: %',deployment,response;
                END IF;
            ELSE
                request_ref := reply#>>'{result,structuredContent,request}';
                IF response.status$ <> 200 OR NOT EXISTS (
                    SELECT FROM demo_request WHERE ref$::text=request_ref AND description$=title AND requested_by$=actor
                ) THEN RAISE EXCEPTION '% allowed creation: %',deployment,response; END IF;
            END IF;
            IF (actor=guest OR blocked) AND EXISTS (SELECT FROM demo_request WHERE description$=title) THEN
                RAISE EXCEPTION 'Refused write persisted for % / %',deployment,ctx.email;
            END IF;
            IF actor <> guest THEN
                request.body$ := '{"jsonrpc":"2.0","id":2,"method":"tools/list"}';
                CALL a_mcp_exchange(ctx,request,response);
                IF NOT EXISTS (SELECT FROM jsonb_array_elements(response.body$::jsonb#>'{result,tools}') t WHERE t->>'name'='get_request') THEN
                    RAISE EXCEPTION '% tool discovery: %',deployment,response;
                END IF;
                -- Give the requester a readable row even in a deployment where creation is refused.
                INSERT INTO demo_request(ref$,version$,description$,state$,requested_by$)
                    VALUES (a_uuid_v7((SELECT right(id,4) FROM a_type_map WHERE type_name='demo_request')),0,'Readable request',
                        (SELECT ref$ FROM demo_request_state WHERE predefined_name$='new$'), actor)
                    RETURNING ref$ INTO request_ref;
                request.body$ := jsonb_set(rpc,'{params}',jsonb_build_object('name','get_request','arguments',
                    jsonb_build_object('request',request_ref)))::text;
                CALL a_mcp_exchange(ctx,request,response);
                IF response.body$::jsonb#>>'{result,structuredContent,request}' IS DISTINCT FROM request_ref THEN
                    RAISE EXCEPTION '% / % read: %',deployment,ctx.email,response;
                END IF;
            END IF;
            IF deployment='qa' AND actor=corporate THEN
                -- Corporate status must not grant the ordinary request edit permission.
                UPDATE demo_request_permission SET can_edit_requests$=false WHERE user$=corporate;
                title := 'Corporate account without request edit permission';
                request.body$ := jsonb_set(rpc,'{params,arguments,title}',to_jsonb(title))::text;
                CALL a_mcp_exchange(ctx,request,response);
                reply := response.body$::jsonb;
                IF reply#>'{result,isError}' IS DISTINCT FROM 'true'::jsonb
                    OR reply#>>'{result,content,0,text}' IS DISTINCT FROM 'The configuration refused this operation'
                    OR EXISTS (SELECT FROM demo_request WHERE description$=title) THEN
                    RAISE EXCEPTION 'Corporate account bypassed request edit permission: %',reply;
                END IF;
                UPDATE demo_request_permission SET can_edit_requests$=true WHERE user$=corporate;
            END IF;
        END LOOP;
    END LOOP;
    PERFORM set_config('typeser.environment','qa',true);
    ctx.current_user_ref := corporate; ctx.real_user_ref := member;
    IF a_runtime_write_refusal(ctx) IS DISTINCT FROM reason THEN RAISE EXCEPTION 'Real non-corp account admitted'; END IF;
    ctx.current_user_ref := member; ctx.real_user_ref := corporate;
    IF a_runtime_write_refusal(ctx) IS DISTINCT FROM reason THEN RAISE EXCEPTION 'Effective non-corp account admitted'; END IF;

    UPDATE a_auth_user SET corp=true WHERE id=member;
    upload_payload := jsonb_build_object('1','00000000-0000-0000-0000-00000000083e',
        '2','{}'::jsonb,'3','[]'::jsonb,'4',gen_random_uuid())::text;
    CALL a_admit_blob_write('www',entry_site,entry_id,'http://localhost:' || (entry_id+1),cookie_hash,upload_payload,'',reply);
    IF reply->>'ok' IS DISTINCT FROM '1' THEN RAISE EXCEPTION 'Corporate upload admission failed: %',reply; END IF;
    UPDATE a_auth_user SET corp=false WHERE id=member;
    CALL a_finish_blob_write(upload_payload,reply);
    IF reply->>'ok' IS DISTINCT FROM '0' OR strpos(reply::text,reason)=0 THEN
        RAISE EXCEPTION 'Revoking corp during an upload must prevent the final write: %',reply;
    END IF;
END;
$verify$;
ROLLBACK;
