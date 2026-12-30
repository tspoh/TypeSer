-- Run as the owner in an isolated published schema, then app,pg_temp on search_path.
-- Load the matching Save to PG JSON into pg_temp.shadow_publication(source jsonb).
-- Requires six ordinary enumerations with generated default read policies.
BEGIN;
SET LOCAL plpgsql.check_asserts = on;
DO $test$
DECLARE
    payload jsonb := (SELECT source FROM pg_temp.shadow_publication);
    ctx a_ctx;
    result a_result;
    response jsonb;
    names text[];
    rels oid[];
    keep oid;
    caption_type text;
    narrowed jsonb;
    rejected boolean := false;
    i integer;
BEGIN
    SELECT array_agg(type_name ORDER BY id), array_agg(class_oid ORDER BY id)
      INTO names, rels
      FROM (
        SELECT m.id, m.type_name, m.class_oid
        FROM a_type_map m JOIN pg_class c ON c.oid=m.class_oid
        WHERE m.t_typ='t' AND m.typ='md_enum' AND c.relnatts=4
          AND NOT c.relhastriggers AND NOT c.relhasrules
          AND a_conf_has_enum_read(m.class_oid,m.type_name)
          AND EXISTS (SELECT FROM jsonb_array_elements(payload->'types') t
                      WHERE t->>'id'=m.id AND length(t#>>'{predefined_values,0,fields,-2}')>1)
        ORDER BY m.id LIMIT 6
      ) sample;
    ASSERT cardinality(rels)=6, 'Six populated standard enums required';
    SELECT oid INTO STRICT keep FROM pg_policy WHERE polrelid=rels[1] AND polname='a_rls_enum_default';
    SELECT field_type_id INTO STRICT caption_type FROM a_type_field_map
        WHERE class_oid=rels[1] AND field_id='-2';
    SELECT jsonb_agg(CASE WHEN t->>'id'=caption_type THEN jsonb_set(t,'{new_base}','"varchar(1)"') ELSE t END)
        INTO narrowed FROM jsonb_array_elements(payload->'types') t;
    BEGIN
        PERFORM a_conf_validate_representation(narrowed);
    EXCEPTION WHEN raise_exception THEN
        IF SQLERRM NOT LIKE '%exceeds the new caption length 1;%' THEN RAISE; END IF;
        rejected := true;
    END;
    ASSERT rejected, 'Caption narrowing bypassed data validation';
    PERFORM a_conf_validate_representation(payload->'types');
    ASSERT NOT EXISTS (SELECT FROM pg_locks WHERE pid=pg_backend_pid() AND relation=rels[1]),
        'Caption validation opened a physically bounded enum';

    EXECUTE format('ALTER POLICY a_rls_enum_default ON %I USING (false)',names[2]);
    EXECUTE format('ALTER TABLE %I DISABLE ROW LEVEL SECURITY',names[3]);
    EXECUTE format('GRANT INSERT,UPDATE ON %I TO r1_runtime',names[3]);
    EXECUTE format('GRANT UPDATE("description$") ON %I TO r1_runtime',names[3]);
    -- Change a default, remove another, and let a pre-policy hook invalidate
    -- a retained policy after the structural pass but before policy execution.
    payload := jsonb_set(payload,'{rls_policies}',(
        SELECT jsonb_agg(CASE WHEN item->>'file_name'=names[4]||'$default_read-rls_select_permissive.sql'
            THEN jsonb_set(item,'{sql}',to_jsonb(replace(item->>'sql','USING (true)','USING (false)')))
            ELSE item END ORDER BY ord)
        FROM jsonb_array_elements(payload->'rls_policies') WITH ORDINALITY src(item,ord)
        WHERE item->>'file_name'<>names[5]||'$default_read-rls_select_permissive.sql'));
    payload := jsonb_set(payload,'{configuration_pre_policies}',payload->'configuration_pre_policies' ||
        jsonb_build_array(jsonb_build_object('file_name','probe-on_configuration_pre_policies.sql',
            'sql',format('ALTER POLICY a_rls_enum_default ON %I USING (false)',names[6]))));

    SELECT id INTO STRICT ctx.current_user_ref FROM a_auth_user WHERE email='1@localhost' AND dba;
    ctx.real_user_ref:=ctx.current_user_ref; ctx.site:=a_runtime_site_ref(0::smallint);
    ctx.request_mode:='dba'; ctx.proc:='conf-save'; result.failed:=false;
    CALL a_set_user_context(ctx);
    CALL a_call_conf(ctx,result,payload,response);
    ASSERT NOT result.failed, left(result.msg::text,450);
    ASSERT EXISTS (SELECT FROM pg_policy WHERE polrelid=rels[1] AND oid=keep),
        'Unchanged policy was replaced';
    ASSERT NOT EXISTS (SELECT FROM pg_locks l WHERE l.pid=pg_backend_pid() AND l.granted
        AND ((l.relation=rels[1] AND l.mode='AccessExclusiveLock')
          OR l.relation IN (SELECT indexrelid FROM pg_index WHERE indrelid=rels[1]))),
        'Unchanged enum retained exclusive or index locks';
    ASSERT EXISTS (SELECT FROM pg_locks WHERE pid=pg_backend_pid() AND relation=rels[1]
        AND mode='ShareLock' AND granted), 'Enumeration check lost its writer protection';
    FOREACH i IN ARRAY ARRAY[1,2,3,6] LOOP
        ASSERT a_conf_has_enum_read(rels[i],names[i]), 'Default SELECT policy missing or invalid';
    END LOOP;
    ASSERT (SELECT relrowsecurity FROM pg_class WHERE oid=rels[3]), 'RLS was left disabled';
    ASSERT NOT has_table_privilege('r1_runtime',rels[3],'INSERT,UPDATE,DELETE')
       AND NOT has_column_privilege('r1_runtime',rels[3],'description$','UPDATE'), 'Stale write grants survived';
    ASSERT (SELECT pg_get_expr(polqual,polrelid)='false' FROM pg_policy
            WHERE polrelid=rels[4] AND polname='a_rls_enum_default'), 'Changed script was skipped';
    ASSERT NOT EXISTS (SELECT FROM pg_policy WHERE polrelid=rels[5] AND polname='a_rls_enum_default'),
        'Obsolete policy was retained';
END $test$;
ROLLBACK;
