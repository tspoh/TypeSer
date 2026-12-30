-- Disposable published schema first on search_path, then app,pg_temp.
-- Load the matching Save to PG request into pg_temp.shadow_publication(source jsonb).
-- Requires two empty plain catalogs with only the five standard fields, a
-- constrained typed reference, sys_any_ref, sys_bool and a generated presentation.
BEGIN;
SET LOCAL plpgsql.check_asserts = on;
CREATE TEMP TABLE file_snapshot(rel oid PRIMARY KEY, filenode oid);
DO $test$
DECLARE
    ctx a_ctx;
    result a_result;
    response jsonb;
    payload jsonb := (SELECT source FROM pg_temp.shadow_publication);
    owner record;
    fallback_id text;
    typed_ref text;
    ix integer;
    old_xmin xid;
    checked boolean;
BEGIN
    SELECT id INTO STRICT ctx.current_user_ref FROM a_auth_user WHERE email='1@localhost' AND dba;
    ctx.real_user_ref:=ctx.current_user_ref; ctx.site:=a_runtime_site_ref(0::smallint);
    ctx.request_mode:='dba'; ctx.proc:='conf-save'; result.failed:=false;
    CALL a_set_user_context(ctx);
    FOR owner IN
        SELECT m.id,m.type_name,m.class_oid,m.presentation_function_oid,p.xmin AS function_version
        FROM a_type_map m JOIN pg_class c ON c.oid=m.class_oid
        JOIN pg_proc p ON p.oid=m.presentation_function_oid
        WHERE m.t_typ='t' AND m.typ='md_catalog' AND c.relkind='r'
          AND NOT (c.relhastriggers OR c.relhasrules OR c.relhassubclass OR c.relispartition)
          AND pg_relation_size(c.oid)=0 AND m.presentation_function_oid IS NOT NULL
          AND (SELECT array_agg(f.field_name::text ORDER BY f.field_name COLLATE "C")
               FROM a_type_field_map f WHERE f.owner_id=m.id)
                =ARRAY['description$','is_deleted$','predefined_name$','ref$','version$']
        ORDER BY m.id
    LOOP
        IF fallback_id IS NULL THEN
            SELECT f.field_type_id INTO typed_ref FROM a_type_field_map f
            JOIN a_type_map d ON d.id=f.field_type_id
            WHERE f.owner_id=owner.id AND f.field_name='ref$' AND d.t_typ='f'
              AND EXISTS (SELECT FROM pg_constraint c WHERE c.contypid=d.type_oid);
            IF typed_ref IS NOT NULL THEN fallback_id:=owner.id; END IF;
        ELSE EXIT; END IF;
    END LOOP;
    ASSERT fallback_id IS NOT NULL AND owner.id<>fallback_id, 'Two empty standard catalogs required';
    EXECUTE format('INSERT INTO %I("ref$","description$","version$","is_deleted$")
        SELECT (''00000000-0000-0000-0000-''||lpad(to_hex(i),8,''0'')||$1)::uuid,i::text,17,false
        FROM generate_series(1,50000) i',owner.type_name) USING right(owner.id,4);
    EXECUTE format('CREATE INDEX publication_test_idx ON %I ("description$")',owner.type_name);
    EXECUTE format('SELECT xmin FROM %I LIMIT 1',owner.type_name) INTO STRICT old_xmin;
    INSERT INTO file_snapshot
        SELECT c.oid,pg_relation_filenode(c.oid) FROM pg_class c
        WHERE c.oid=owner.class_oid OR c.oid IN (SELECT indexrelid FROM pg_index WHERE indrelid=owner.class_oid);

    SELECT ord::int-1 INTO STRICT ix FROM jsonb_array_elements(payload->'types') WITH ORDINALITY t(value,ord)
        WHERE value->>'id'=owner.id;
    payload:=jsonb_insert(payload,ARRAY['types',ix::text,'attributes','-1'],
        '{"typ":"a","id":812,"new_name":"extra_link$","new_type":"f7c4","indexing":"No"}',true);
    payload:=jsonb_insert(payload,ARRAY['types',ix::text,'attributes','-1'],
        '{"typ":"a","id":813,"new_name":"test_flag$","new_type":"1ffda","indexing":"No"}',true);
    SELECT ord::int-1 INTO STRICT ix FROM jsonb_array_elements(payload->'types') WITH ORDINALITY t(value,ord)
        WHERE value->>'id'=fallback_id;
    payload:=jsonb_insert(payload,ARRAY['types',ix::text,'attributes','-1'],
        jsonb_build_object('typ','a','id',814,'new_name','requires_check$','new_type',typed_ref,'indexing','No'),true);
    BEGIN
        PERFORM set_config('r1.restructure_fault','after_shadow_types',true);
        CALL a_call_conf(ctx,result,payload,response);
        ASSERT result.failed AND result.msg::text LIKE '%FAULT_INJECTION: after_shadow_types%',left(result.msg::text,450);
        ASSERT NOT EXISTS(SELECT FROM pg_attribute WHERE attrelid=owner.class_oid AND attname='extra_link$');
        RAISE SQLSTATE 'ZX001';
    EXCEPTION WHEN SQLSTATE 'ZX001' THEN NULL;
    END;
    result:=NULL; result.failed:=false; response:=NULL;
    CALL a_call_conf(ctx,result,payload,response);
    ASSERT NOT result.failed,left(result.msg::text,450);
    ASSERT EXISTS (SELECT FROM pg_temp.tmp_conf_restructure_plan WHERE type_id=owner.id AND action='ADD_COLUMNS_IN_PLACE');
    ASSERT EXISTS (SELECT FROM pg_temp.tmp_conf_restructure_plan WHERE type_id=fallback_id AND action='SHADOW_REBUILD');
    ASSERT NOT EXISTS (SELECT FROM file_snapshot WHERE pg_relation_filenode(rel) IS DISTINCT FROM filenode);
    ASSERT EXISTS (SELECT FROM a_type_map m JOIN pg_proc p ON p.oid=m.presentation_function_oid
                   WHERE m.id=owner.id AND p.oid=owner.presentation_function_oid AND p.xmin=owner.function_version),
           'ADD COLUMN unnecessarily replaced the unchanged presentation function';
    ASSERT EXISTS (SELECT FROM pg_attribute WHERE attrelid=owner.class_oid AND attname='test_flag$'
        AND attnotnull AND NOT atthasdef);
    ASSERT (SELECT count(*)=2 FROM a_type_field_map WHERE owner_id=owner.id AND field_id IN ('812','813'));
    EXECUTE format('SELECT count(*)=50000 AND bool_and("extra_link$" IS NULL AND "test_flag$" IS FALSE
        AND "version$"=17 AND xmin=$1 AND presentation(t) IS NOT NULL) FROM %I t',owner.type_name)
        INTO checked USING old_xmin;
    ASSERT checked, 'Existing rows or their versions changed';
END $test$;
ROLLBACK;
