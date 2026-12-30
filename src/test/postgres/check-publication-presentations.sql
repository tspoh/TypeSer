-- Run as the owner of an isolated, published schema first on search_path.
-- Requires one ordinary catalog with a standard description and at least two
-- published presentation functions. No request dump or Java host is needed.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL plpgsql.check_asserts=on;

DO $checks$
DECLARE
    item record;
    target regprocedure;
    before_tid tid;
    change_tid tid;
    payload jsonb;
    changed jsonb;
    description text;
    probe uuid;
BEGIN
    ASSERT NOT has_table_privilege('r1_runtime','a_runtime_installation','UPDATE')
       AND NOT has_table_privilege('r1_runtime','a_presentation_cache','UPDATE');
    ASSERT NOT has_function_privilege('r1_runtime','a_publish_presentation(oid,text,text)','EXECUTE');
    SELECT tm.id,tm.type_name,tm.presentation_function_oid AS fn
      INTO STRICT item FROM a_type_map tm
      JOIN a_type_field_map f ON f.owner_id=tm.id AND f.field_id='-2'
     WHERE tm.typ='md_catalog' AND tm.t_typ='t' AND tm.type_name<>'a_event_log'
       AND tm.presentation_function_oid IS NOT NULL AND f.field_type_typ='md_string'
       AND f.field_name='description$' AND f.use_for IS NULL
     ORDER BY tm.id LIMIT 1;
    target:=item.fn;
    probe:=('00000000-0000-0000-0000-00000001'||right(item.id,4))::uuid;
    payload:=jsonb_build_array(jsonb_build_object('id',item.id,'t_typ','t','presentation_template',
        '[{"field_id":"-2","prefix":"A ","suffix":"","format":{"kind":"string"}}]'::jsonb));
    CALL a_call_conf_publish_presentations(payload);
    SELECT ctid INTO STRICT before_tid FROM pg_proc WHERE oid=target;
    CALL a_call_conf_publish_presentations(payload);
    ASSERT (SELECT ctid=before_tid FROM pg_proc WHERE oid=target), 'Identical template ran DDL';
    changed:=jsonb_set(payload,'{0,presentation_template,0,prefix}','"B "'::jsonb);
    CALL a_call_conf_publish_presentations(changed);
    SELECT ctid INTO STRICT change_tid FROM pg_proc WHERE oid=target;
    ASSERT change_tid<>before_tid, 'Changed template was ignored';
    EXECUTE format('SELECT presentation(jsonb_populate_record(NULL::%I,$1))',item.type_name)
        INTO description USING jsonb_build_object('ref$',probe,'description$','sample');
    ASSERT description='B sample', description;
    -- Two versions written by the same transaction share xmin. A manual
    -- change to the executable function must still invalidate this entry.
    EXECUTE format('ALTER FUNCTION %s VOLATILE',target);
    CALL a_call_conf_publish_presentations(changed);
    ASSERT (SELECT provolatile='s' FROM pg_proc WHERE oid=target), 'Same-transaction change was missed';
    SELECT ctid INTO STRICT change_tid FROM pg_proc WHERE oid=target;
    BEGIN
        CALL a_call_conf_publish_presentations(jsonb_set(changed,'{0,presentation_template,0,field_id}','"missing"'));
        ASSERT false, 'Invalid template bypassed validation';
    EXCEPTION WHEN raise_exception THEN
        IF SQLERRM NOT LIKE 'Presentation template field is unavailable:%' THEN RAISE; END IF;
    END;
    ASSERT (SELECT ctid=change_tid FROM pg_proc WHERE oid=target);
    -- A cache lookup must reject an old OID even for the same source text.
    EXECUTE format('DROP FUNCTION %s RESTRICT',target);
    CALL a_call_conf_publish_presentations(changed);
    ASSERT (SELECT c.function_oid<>target AND p.xmin=c.function_version AND p.ctid=c.function_tuple
                 AND has_function_privilege('r1_runtime',p.oid,'EXECUTE')
             FROM a_type_map m JOIN a_presentation_cache c ON c.function_oid=m.presentation_function_oid
             JOIN pg_proc p ON p.oid=c.function_oid WHERE m.id=item.id);
END $checks$;

ROLLBACK;
