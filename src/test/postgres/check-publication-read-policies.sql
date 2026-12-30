-- Run in a disposable published schema as owner with a matching request in
-- pg_temp.shadow_publication. Requires eight ordinary catalogs. All DDL rolls back.
BEGIN;
SET LOCAL plpgsql.check_asserts=on;
DO $test$
DECLARE
    payload jsonb := (SELECT source FROM pg_temp.shadow_publication);
    ctx a_ctx;
    res a_result;
    response jsonb;
    names text[];
    ids oid[];
    retained oid[];
    old_policy record;
    scripts jsonb := '[]';
    command text;
    p text;
    saved oid;
BEGIN
    SELECT array_agg(type_name ORDER BY id),array_agg(class_oid ORDER BY id)
    INTO names,ids FROM (SELECT id,type_name,class_oid FROM a_type_map
        WHERE t_typ='t' AND typ='md_catalog' AND left(type_name,2)<>'a_'
          AND type_name ~ '^[a-z][a-z0-9_]*$' ORDER BY id LIMIT 8) matched;
    ASSERT cardinality(ids)=8;
    FOR i IN 1..8 LOOP
        FOR old_policy IN SELECT polname FROM pg_policy WHERE polrelid=ids[i] LOOP
            EXECUTE format('DROP POLICY %I ON %I',old_policy.polname,names[i]);
        END LOOP;
        p:='a_rls_'||(210000+i);
        EXECUTE format('CREATE POLICY %I ON %I FOR SELECT TO r1_runtime USING (true)',p,names[i]);
        SELECT oid INTO STRICT saved FROM pg_policy WHERE polrelid=ids[i] AND polname=p;
        retained:=array_append(retained,saved);
        IF i=2 THEN CONTINUE; END IF; -- removed declaration
        command:=format(E'--<<MD\n-- Trigger type: rls_select_permissive\nDROP POLICY IF EXISTS %1$s ON %2$s;\n' ||
            E'CREATE POLICY %1$s\nON %2$s\nAS PERMISSIVE\nFOR SELECT\nTO r1_runtime\n--MD>>\n\nUSING (true);',p,names[i]);
        CASE i
            WHEN 1 THEN command:=replace(command,E'\n',E'\r\n');
            WHEN 3 THEN command:=replace(command,'USING (true)','USING (false)');
            WHEN 4 THEN EXECUTE format('ALTER POLICY %I ON %I TO PUBLIC',p,names[i]);
            WHEN 5 THEN EXECUTE format('ALTER POLICY %I ON %I USING (false)',p,names[i]);
            WHEN 6 THEN command:=command||E'\nSELECT set_config(''typeser.policy_test'', ''ran'', true);';
            WHEN 7 THEN EXECUTE format('CREATE POLICY test_extra ON %I AS RESTRICTIVE FOR SELECT USING (false)',names[i]);
            ELSE NULL;
        END CASE;
        scripts:=scripts||jsonb_build_array(jsonb_build_object('file_name',names[i]||'$read-rls_select_permissive.sql','sql',command));
    END LOOP;
    EXECUTE format('GRANT UPDATE("description$") ON %I TO r1_runtime',names[1]);
    EXECUTE format('REVOKE SELECT ON %I FROM r1_runtime',names[4]);
    payload:=jsonb_set(payload,'{rls_policies}',scripts);
    payload:=jsonb_set(payload,'{configuration_pre_policies}',jsonb_build_array(jsonb_build_object(
        'file_name','test-on_configuration_pre_policies.sql',
        'sql',format('ALTER POLICY a_rls_210008 ON %I USING (false)',names[8]))));
    SELECT id INTO STRICT ctx.current_user_ref FROM a_auth_user WHERE email='1@localhost' AND dba;
    ctx.real_user_ref:=ctx.current_user_ref; ctx.site:=a_runtime_site_ref(0::smallint);
    ctx.request_mode:='dba'; ctx.proc:='conf-save'; res.failed:=false;
    CALL a_set_user_context(ctx);
    CALL a_call_conf(ctx,res,payload,response);
    ASSERT NOT res.failed,left(res.msg::text,450);
    ASSERT EXISTS (SELECT FROM pg_policy WHERE polrelid=ids[1] AND oid=retained[1]);
    ASSERT NOT has_column_privilege('r1_runtime',ids[1],'description$','UPDATE');
    ASSERT has_table_privilege('r1_runtime',ids[4],'SELECT');
    ASSERT NOT EXISTS (SELECT FROM pg_policy WHERE polrelid=ids[2]);
    ASSERT (SELECT pg_get_expr(polqual,polrelid)='false' FROM pg_policy WHERE polrelid=ids[3]);
    ASSERT current_setting('typeser.policy_test',true)='ran';
    FOR i IN 4..8 LOOP
        ASSERT a_conf_has_plain_read(ids[i],names[i],'a_rls_'||(210000+i));
        ASSERT NOT EXISTS (SELECT FROM pg_policy WHERE oid=retained[i]);
    END LOOP;
END $test$;
ROLLBACK;
